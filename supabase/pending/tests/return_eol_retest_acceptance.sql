\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir production_eol_approval_acceptance.sql
ALTER TABLE public.production_units ADD COLUMN work_order_id uuid;
ALTER TABLE public.production_unit_tests ADD COLUMN work_order_id uuid, ADD COLUMN notes text;
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_retest_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.fixture_retest_previous_permission(actor,permission) OR
    (actor = '00000000-0000-4000-8000-000000000062' AND permission = 'production.edit')
$$;
INSERT INTO public.customer_returns VALUES ('00000000-0000-4000-8000-000000000096', 'ANALYSIS',
  '00000000-0000-4000-8000-000000000091', '2025-01-01');
\ir ../20261028_return_eol_retest.sql
CREATE FUNCTION pg_temp.retest(result text) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.record_return_eol_retest('00000000-0000-4000-8000-000000000096',
    '00000000-0000-4000-8000-000000000097', result, 'RMA bench EOL test')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.retest('PASS');
  RAISE EXCEPTION 'Tester permission bypass' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Production edit permission, test result and evidence are required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT pg_temp.retest('PASS');
SELECT pg_temp.retest('PASS');
DO $$
BEGIN
  PERFORM pg_temp.retest('FAIL');
  RAISE EXCEPTION 'Conflicting retry accepted' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The retest request already identifies a different result' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'return_eol_test_recorded') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.production_unit_tests
      WHERE id = '00000000-0000-4000-8000-000000000097' AND result = 'PASS' AND approved_at IS NULL
        AND measured_data->>'customer_return_id' = '00000000-0000-4000-8000-000000000096')
  THEN RAISE EXCEPTION 'Retest was not stored once as unapproved evidence'; END IF;
END;
$$;
SELECT 'Return EOL retest recording passed' AS result;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
SELECT public.approve_production_eol_test('00000000-0000-4000-8000-000000000091',
  '00000000-0000-4000-8000-000000000097', 'Verified RMA bench evidence');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT public.record_customer_return_shipment('00000000-0000-4000-8000-000000000096',
  '00000000-0000-4000-8000-000000000097', '2025-01-02T12:00Z', 'Linked retest tracking');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.customer_return_shipments
    WHERE return_id = '00000000-0000-4000-8000-000000000096'
      AND eol_test_id = '00000000-0000-4000-8000-000000000097'
      AND tracking_reference = 'Linked retest tracking')
  THEN RAISE EXCEPTION 'Recorded RMA retest did not carry through QA approval to shipment'; END IF;
END;
$$;
RESET ROLE;
SELECT 'RMA retest, approval and shipment passed end to end' AS result;
