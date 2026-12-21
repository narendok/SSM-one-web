\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.hr_employee_onboardings (id uuid PRIMARY KEY, employee_id uuid, plan_id uuid, status text,
  welcome_kit_status text, completed_at timestamptz);
CREATE TABLE public.hr_employee_onboarding_items (onboarding_id uuid, source_item_id uuid, is_required boolean, status text);
CREATE TABLE public.hr_onboarding_items (id uuid PRIMARY KEY, plan_id uuid);
CREATE FUNCTION public.can_manage_onboarding(actor uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062'
$$;
INSERT INTO public.hr_employee_onboardings VALUES ('00000000-0000-4000-8000-000000000090',
  '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000091', 'in_progress', 'pending', NULL);
INSERT INTO public.hr_employee_onboarding_items VALUES
  ('00000000-0000-4000-8000-000000000090', '00000000-0000-4000-8000-000000000092', true, 'pending'),
  ('00000000-0000-4000-8000-000000000090', NULL, false, 'pending');
\ir ../20261104_finalize_employee_onboarding.sql
CREATE FUNCTION pg_temp.finish(action text) RETURNS text LANGUAGE sql AS $$
  SELECT public.finalize_employee_onboarding('00000000-0000-4000-8000-000000000090', action)
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.finish('welcome_kit_ready');
  RAISE EXCEPTION 'Unauthorized welcome kit update' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Onboarding management permission is required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT pg_temp.finish('welcome_kit_ready');
DO $$
BEGIN
  PERFORM pg_temp.finish('complete');
  RAISE EXCEPTION 'Required step was bypassed' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Finish required steps and the welcome kit before completing onboarding' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.hr_employee_onboarding_items SET status = 'completed' WHERE is_required;
INSERT INTO public.hr_onboarding_items VALUES
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000091');
UPDATE public.hr_employee_onboarding_items SET source_item_id = NULL WHERE is_required;
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.finish('complete');
  RAISE EXCEPTION 'Missing checklist was bypassed' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The plan checklist is missing' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.hr_employee_onboarding_items SET source_item_id = '00000000-0000-4000-8000-000000000092' WHERE is_required;
SET ROLE authenticated;
SELECT pg_temp.finish('complete');
SELECT pg_temp.finish('complete');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hr_employee_onboardings WHERE status = 'completed' AND completed_at IS NOT NULL)
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type = 'employee_onboarding') <> 2
  THEN RAISE EXCEPTION 'Onboarding and its completion audit were not recorded exactly once'; END IF;
END;
$$;
SELECT 'Onboarding completion passed' AS result;
