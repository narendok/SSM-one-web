\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.hr_employee_onboardings (id uuid PRIMARY KEY, employee_id uuid, plan_id uuid, status text,
  welcome_kit_status text NOT NULL CHECK (welcome_kit_status IN ('not_required','pending','prepared','issued')), completed_at timestamptz, created_by uuid, started_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.hr_employee_onboarding_items (onboarding_id uuid, source_item_id uuid, is_required boolean, status text DEFAULT 'pending', title text, description text, owner_kind text, owner_user_id uuid, due_date date, sort_order integer);
CREATE TABLE public.hr_onboarding_items (id uuid PRIMARY KEY, plan_id uuid, title text, description text, owner_kind text, due_offset_days integer, is_required boolean, sort_order integer);
ALTER TABLE public.employees ADD COLUMN date_of_joining date, ADD COLUMN reporting_manager_user_id uuid;
CREATE FUNCTION public.can_manage_onboarding(actor uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062'
$$;
INSERT INTO public.hr_employee_onboardings (id, employee_id, plan_id, status, welcome_kit_status, completed_at) VALUES ('00000000-0000-4000-8000-000000000090',
  '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000091', 'in_progress', 'pending', NULL);
INSERT INTO public.hr_employee_onboarding_items (onboarding_id, source_item_id, is_required, status) VALUES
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
SELECT pg_temp.finish('welcome_kit_ready');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hr_employee_onboardings WHERE welcome_kit_status = 'prepared')
  THEN RAISE EXCEPTION 'Expected a prepared kit'; END IF;
END;
$$;
UPDATE public.hr_employee_onboardings SET welcome_kit_status = 'issued';
SET ROLE authenticated;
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
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000091', 'Orientation', NULL, 'hr', 2, true, 1);
INSERT INTO public.employees (id, employment_status, date_of_joining)
VALUES ('00000000-0000-4000-8000-000000000061', 'ACTIVE', '2026-12-31')
ON CONFLICT (id) DO UPDATE SET date_of_joining = EXCLUDED.date_of_joining;
INSERT INTO public.hr_onboarding_items VALUES
  ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000091', 'Safety', NULL, 'hr', 3, true, 2);
UPDATE public.hr_employee_onboarding_items SET source_item_id = '00000000-0000-4000-8000-000000000093' WHERE is_required;
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.finish('complete');
  RAISE EXCEPTION 'Missing checklist was bypassed' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The plan checklist is missing' THEN RAISE; END IF;
END;
$$;
SELECT pg_temp.finish('restore_checklist');
SELECT pg_temp.finish('restore_checklist');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hr_employee_onboarding_items WHERE source_item_id IS NOT NULL) <> 2
    OR NOT EXISTS (SELECT 1 FROM public.hr_employee_onboarding_items WHERE source_item_id IS NOT NULL
      AND due_date = '2027-01-02' AND title = 'Orientation' AND is_required AND status = 'pending')
  THEN RAISE EXCEPTION 'Checklist recovery did not restore one correctly scheduled step'; END IF;
END;
$$;
INSERT INTO public.hr_employee_onboarding_items SELECT * FROM public.hr_employee_onboarding_items WHERE title = 'Orientation';
DO $$
BEGIN
  PERFORM pg_temp.finish('restore_checklist');
  RAISE EXCEPTION 'Duplicate was ignored' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Duplicate checklist steps require HR review' THEN RAISE; END IF;
END;
$$;
DELETE FROM public.hr_employee_onboarding_items WHERE ctid IN
  (SELECT ctid FROM public.hr_employee_onboarding_items WHERE title = 'Orientation' LIMIT 1);
UPDATE public.hr_employee_onboarding_items SET status = 'completed' WHERE title = 'Orientation';
SET ROLE authenticated;
SELECT pg_temp.finish('complete');
SELECT pg_temp.finish('complete');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hr_employee_onboardings WHERE status = 'completed' AND welcome_kit_status = 'issued' AND completed_at IS NOT NULL)
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type = 'employee_onboarding') <> 3
  THEN RAISE EXCEPTION 'Onboarding and its completion audit were not recorded exactly once'; END IF;
END;
$$;
SELECT 'Onboarding completion passed' AS result;
INSERT INTO public.hr_employee_onboardings (id,employee_id,status,welcome_kit_status,created_by,provisioning_reviews)
VALUES ('00000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000061','in_progress','not_required',
'00000000-0000-4000-8000-000000000062','[{"title":"Assets","description":"EOL"},{"title":"Skills","description":"Supervised"}]');
DO $$
DECLARE
  target uuid := '00000000-0000-4000-8000-000000000099';
BEGIN
  BEGIN
    PERFORM public.finalize_employee_onboarding(target,'complete');
    RAISE EXCEPTION 'Missing reviews bypassed' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Restore missing provisioning reviews first' THEN RAISE; END IF;
  END;
  PERFORM public.finalize_employee_onboarding(target,'restore_checklist');
  UPDATE public.hr_employee_onboarding_items SET status='completed' WHERE onboarding_id=target AND title='Assets';
  DELETE FROM public.hr_employee_onboarding_items WHERE onboarding_id=target AND title='Skills';
  PERFORM public.finalize_employee_onboarding(target,'restore_checklist');
  PERFORM public.finalize_employee_onboarding(target,'restore_checklist');
  IF (SELECT count(*) FROM public.hr_employee_onboarding_items WHERE onboarding_id=target) <> 2
    OR NOT EXISTS (SELECT 1 FROM public.hr_employee_onboarding_items WHERE onboarding_id=target AND title='Skills'
      AND status='pending' AND is_required AND due_date='2026-12-31' AND description='Supervised')
  THEN RAISE EXCEPTION 'Review restore failed'; END IF;
  UPDATE public.hr_employee_onboarding_items SET status='completed' WHERE onboarding_id=target AND title='Skills';
  PERFORM public.finalize_employee_onboarding(target,'complete');
END;
$$;
SELECT 'Provisioning recovery passed' AS result;
