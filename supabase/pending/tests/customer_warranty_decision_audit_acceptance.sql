\set ON_ERROR_STOP on
-- Run only in a disposable local PostgreSQL database.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.customer_warranty_claims (
  id uuid PRIMARY KEY, eligibility_status text NOT NULL DEFAULT 'REVIEW_REQUIRED',
  eligibility_notes text, status text NOT NULL DEFAULT 'OPEN',
  complaint_id uuid, customer_id uuid, production_unit_id uuid
);
GRANT SELECT, UPDATE ON public.customer_warranty_claims TO authenticated;
INSERT INTO public.customer_warranty_claims (id, production_unit_id)
VALUES ('00000000-0000-4000-8000-000000000090', '00000000-0000-4000-8000-000000000091');
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_warranty_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062' AND permission = 'customer_service.edit'
$$;
\ir ../20261025_customer_warranty_decision_audit.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  UPDATE public.customer_warranty_claims SET eligibility_status = 'IN_WARRANTY', eligibility_notes = 'Validated dispatch';
  RAISE EXCEPTION 'Unassigned reviewer changed eligibility' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Warranty review permission is required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  UPDATE public.customer_warranty_claims SET eligibility_status = 'IN_WARRANTY';
  RAISE EXCEPTION 'Decision saved without evidence' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An open warranty claim and decision evidence are required' THEN RAISE; END IF;
END;
$$;
UPDATE public.customer_warranty_claims SET eligibility_status = 'IN_WARRANTY', eligibility_notes = 'Validated dispatch';
UPDATE public.customer_warranty_claims SET eligibility_status = 'IN_WARRANTY';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'warranty_eligibility_decided') <> 1
    OR NOT EXISTS (SELECT 1 FROM public.activity_log WHERE action = 'warranty_eligibility_decided'
      AND actor_user_id = '00000000-0000-4000-8000-000000000062'
      AND after_data->>'eligibility_status' = 'IN_WARRANTY'
      AND after_data->>'decision_note' = 'Validated dispatch'
      AND after_data->>'production_unit_id' = '00000000-0000-4000-8000-000000000091')
  THEN RAISE EXCEPTION 'Warranty evidence was not recorded exactly once'; END IF;
END;
$$;
SELECT 'Warranty decision audit passed' AS result;
