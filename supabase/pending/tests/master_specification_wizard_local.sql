-- Disposable, empty local PostgreSQL only. Synthetic identity and dependencies.
-- This does not replace the JWT acceptance suite. Run with psql -X -f.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '00000000-0000-4000-8000-000000000001'::uuid $$;
CREATE FUNCTION public.has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2 IN ('sales.manage','sales.view') $$;
CREATE FUNCTION public.has_role(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.next_business_number(text,text,text) RETURNS text LANGUAGE sql AS $$ SELECT 'MS-LOCAL'::text $$;
CREATE TABLE public.customers(id uuid PRIMARY KEY);
CREATE TABLE public.sales_opportunities(id uuid PRIMARY KEY, customer_id uuid);
CREATE TABLE public.activity_log(actor_user_id uuid, module_key text, entity_type text, entity_id uuid, action text, summary text, after_data jsonb);
INSERT INTO public.customers VALUES ('00000000-0000-4000-8000-000000000002');
INSERT INTO public.sales_opportunities SELECT '00000000-0000-4000-8000-000000000003', id FROM public.customers;
\ir ../../migrations/20261005183103_2157aab7-4509-46b0-bc31-4d5f6e7785d0.sql
\ir ../20261006_master_specification_controlled_mutation_hardening.sql
SET LOCAL ROLE authenticated;
DO $test$
DECLARE
  customer uuid := '00000000-0000-4000-8000-000000000002';
  opportunity uuid := '00000000-0000-4000-8000-000000000003';
  draft jsonb := '{"proposedName":"Pilot","customerOrInternalOwner":"Local","industryApplication":"Fleet","productFamily":"Tracker","developmentScope":"Prototype","workstreams":["HARDWARE"],"requirementSummary":"Bench","guidedParameters":[{"id":"INT-0047","question":"What is the nominal voltage?","unit":"V","value":"24 V"}]}';
  bad jsonb;
  first_save record;
  second_save record;
BEGIN
  FOREACH bad IN ARRAY ARRAY[
    draft - 'workstreams', draft || '{"workstreams":[null]}'::jsonb,
    draft || '{"guidedParameters":null}'::jsonb,
    draft || '{"guidedParameters":[{"id":"INT-0047","value":" "}]}'::jsonb,
    draft || '{"guidedParameters":[{"id":"INT-0047","value":"1"},{"id":"INT-0047","value":"2"}]}'::jsonb
  ] LOOP
    BEGIN
      PERFORM public.save_master_specification_version(NULL, opportunity, customer, 'Pilot', 0, 'Invalid draft', bad);
      RAISE EXCEPTION 'Unexpected draft accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT IN ('Master Specification payload is incomplete or invalid',
        'Expected a list of guided parameters','Invalid or repeated guided parameter') THEN RAISE; END IF;
    END;
  END LOOP;
  SELECT * INTO STRICT first_save FROM public.save_master_specification_version(NULL, opportunity, customer, 'Pilot', 0, 'Initial draft', draft);
  SELECT * INTO STRICT second_save FROM public.save_master_specification_version(first_save.specification_id, opportunity, customer, 'Pilot', 1, 'Change supply', jsonb_set(draft,'{guidedParameters,0,value}','"12 V"'));
  BEGIN
    PERFORM public.save_master_specification_version(first_save.specification_id, opportunity, customer, 'Pilot', 1, 'Stale draft', draft);
    RAISE EXCEPTION 'Stale write accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Master Specification was changed by another user; reopen before saving' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.save_master_specification_version(first_save.specification_id, opportunity, gen_random_uuid(), 'Pilot', 2, 'Wrong customer', draft);
    RAISE EXCEPTION 'Wrong customer accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Opportunity/customer source mismatch' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.save_master_specification_version(NULL, opportunity, customer, 'Pilot', 0, 'Repeated save', draft);
    RAISE EXCEPTION 'Duplicate initial write accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Master Specification already exists; reopen it before saving' THEN RAISE; END IF;
  END;
  IF NOT EXISTS (
    SELECT FROM public.master_specifications s
    JOIN public.master_specification_versions a ON a.specification_id = s.id
    JOIN public.master_specification_versions b ON b.specification_id = s.id
    WHERE s.id = first_save.specification_id AND s.specification_number = first_save.specification_number
      AND s.customer_id = customer AND s.opportunity_id = opportunity AND s.current_version = 2
      AND a.id = first_save.version_id AND a.version_number = 1 AND a.specification_data = draft
      AND b.id = second_save.version_id AND b.version_number = 2
      AND b.specification_data = jsonb_set(draft,'{guidedParameters,0,value}','"12 V"')
  ) THEN RAISE EXCEPTION 'Revision readback mismatch'; END IF;
END;
$test$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'version_saved') <> 2
    THEN RAISE EXCEPTION 'Expected two audited writes'; END IF;
END $$;
ROLLBACK;
