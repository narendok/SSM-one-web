\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir customer_return_shipment_acceptance.sql
ALTER TABLE public.production_unit_tests ADD COLUMN tested_by uuid;
UPDATE public.production_unit_tests SET tested_by = '00000000-0000-4000-8000-000000000062';
INSERT INTO public.production_unit_tests(id, production_unit_id, test_type, result, tested_at, tested_by)
VALUES ('00000000-0000-4000-8000-000000000094', '00000000-0000-4000-8000-000000000091',
  'EOL', 'PASS', '2025-02-03T12:00Z', '00000000-0000-4000-8000-000000000062');
ALTER FUNCTION public.has_permission(uuid, text) RENAME TO fixture_shipment_permissions;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.fixture_shipment_permissions(actor, permission)
    OR (actor = '00000000-0000-4000-8000-000000000050' AND permission = 'production.approve')
$$;
\ir ../20261027_production_eol_approval.sql
CREATE FUNCTION pg_temp.approve_eol() RETURNS uuid LANGUAGE sql AS $$
  SELECT public.approve_production_eol_test('00000000-0000-4000-8000-000000000091',
    '00000000-0000-4000-8000-000000000094', 'Reviewed EOL evidence')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  PERFORM pg_temp.approve_eol();
  RAISE EXCEPTION 'Operator self-approved' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'A different reviewer must approve the latest passing EOL test for this unit' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
SELECT pg_temp.approve_eol();
SELECT pg_temp.approve_eol();
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'eol_test_approved') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.production_unit_tests
      WHERE id = '00000000-0000-4000-8000-000000000094'
        AND approved_by = '00000000-0000-4000-8000-000000000050' AND approved_at IS NOT NULL)
  THEN RAISE EXCEPTION 'Approval and audit were not recorded exactly once'; END IF;
END;
$$;
SELECT 'Production EOL approval passed' AS result;
