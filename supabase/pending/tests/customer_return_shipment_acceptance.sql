\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.production_units (id uuid PRIMARY KEY);
CREATE TABLE public.customer_returns (id uuid PRIMARY KEY, status text, production_unit_id uuid, received_date date);
GRANT SELECT ON public.customer_returns TO authenticated;
CREATE TABLE public.production_unit_tests (
  id uuid PRIMARY KEY, production_unit_id uuid, test_type text, result text,
  tested_at timestamptz, created_at timestamptz DEFAULT now(), approved_at timestamptz, approved_by uuid, measured_data jsonb
);
ALTER FUNCTION public.has_permission(uuid, text) RENAME TO fixture_shipment_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062' AND permission IN ('customer_service.edit', 'production.approve', 'customer_service.view')
$$;
INSERT INTO public.production_units VALUES ('00000000-0000-4000-8000-000000000091');
INSERT INTO public.customer_returns VALUES ('00000000-0000-4000-8000-000000000090', 'ANALYSIS',
 '00000000-0000-4000-8000-000000000091', '2025-01-01');
INSERT INTO public.production_unit_tests (id, production_unit_id, test_type, result, tested_at, approved_at, approved_by, measured_data)
VALUES ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000091', 'EOL', 'PASS',
 '2025-01-03T12:00Z', '2025-01-03T13:00Z', '00000000-0000-4000-8000-000000000050', '{"customer_return_id":"00000000-0000-4000-8000-000000000099"}'),
 ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000091', 'EOL', 'FAIL',
 '2025-01-04T12:00Z', NULL, NULL, NULL);
\ir ../20261026_customer_return_shipment.sql
CREATE FUNCTION pg_temp.ship() RETURNS uuid LANGUAGE sql AS $$
  SELECT public.record_customer_return_shipment('00000000-0000-4000-8000-000000000090',
    '00000000-0000-4000-8000-000000000092', '2025-01-02T12:00Z', 'Tracking fixture')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.ship();
  RAISE EXCEPTION 'Unauthorized shipment' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Service and Production approval permissions are required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  PERFORM pg_temp.ship();
  RAISE EXCEPTION 'Older EOL pass overrode a later failure' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The latest same-unit EOL test after repair must be passed, approved and linked to this return' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.production_unit_tests SET tested_at = '2025-01-01T12:00Z'
WHERE id = '00000000-0000-4000-8000-000000000093';
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.ship();
  RAISE EXCEPTION 'A test from another return was accepted' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The latest same-unit EOL test after repair must be passed, approved and linked to this return' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.production_unit_tests
SET measured_data = '{"customer_return_id":"00000000-0000-4000-8000-000000000090"}'
WHERE id = '00000000-0000-4000-8000-000000000092';
SET ROLE authenticated;
SELECT pg_temp.ship();
SELECT pg_temp.ship();
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.customer_return_shipments WHERE tracking_reference = 'Tracking fixture')
  THEN RAISE EXCEPTION 'Authorized Service shipment readback failed'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customer_return_shipments)
  THEN RAISE EXCEPTION 'Shipment history was visible without Service permission'; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.customer_return_shipments) <> 1
    OR (SELECT count(*) FROM public.activity_log WHERE action = 'return_shipment_recorded') <> 1
    OR (SELECT status FROM public.customer_returns) <> 'ANALYSIS'
  THEN RAISE EXCEPTION 'Shipment did not pin a single approval independently of return closure'; END IF;
END;
$$;
SELECT 'Return shipment gate passed' AS result;
