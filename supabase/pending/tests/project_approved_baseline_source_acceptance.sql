\set ON_ERROR_STOP on
-- Disposable fixture only. Run with start_decision RESEARCH_POC and DIRECT_PILOT.
\ir sales_project_start_acceptance.sql
RESET ROLE;
ALTER TABLE public.sales_enquiries ADD COLUMN enquiry_number text DEFAULT 'ENQ-TEST';
ALTER TABLE public.sales_opportunities ADD COLUMN opportunity_number text DEFAULT 'OPP-TEST';
CREATE OR REPLACE FUNCTION public.has_permission(actor uuid, permission text)
RETURNS boolean LANGUAGE sql AS $$
  SELECT actor IN ('00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000063')
    AND permission = 'projects.view'
$$;
CREATE FUNCTION public.can_access_department_drive(actor uuid, department uuid, project uuid)
RETURNS boolean LANGUAGE sql AS $$
  SELECT actor IN ('00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000064')
    AND project = current_setting('test.project_id')::uuid
$$;
\ir ../20261023_project_approved_baseline_source.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO STRICT r FROM public.read_project_approved_baseline_source(current_setting('test.project_id')::uuid);
  IF r.signed_scope IS DISTINCT FROM '{"requirementSummary":"12 V supply"}'::jsonb
    OR r.parameter_count <> 2 OR r.signed_parameters->1->>'question' IS DISTINCT FROM 'Voltage?'
    OR r.start_decision IS DISTINCT FROM current_setting('test.start_decision')
  THEN RAISE EXCEPTION 'Signed PRS projection mismatch: %',row_to_json(r); END IF;
  FOR i IN 63..64 LOOP
    PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000'||i,true);
    IF EXISTS (SELECT FROM public.read_project_approved_baseline_source(current_setting('test.project_id')::uuid))
    THEN RAISE EXCEPTION 'Partial project access exposed signed scope'; END IF;
  END LOOP;
END;
$$;
