\set ON_ERROR_STOP on
-- Disposable PostgreSQL only
\ir finalize_employee_onboarding_acceptance.sql
RESET ROLE;
INSERT INTO public.employees(id,user_id,employment_status) VALUES
('00000000-0000-4000-8000-000000001111',null,'INVITED');
INSERT INTO public.hr_employee_onboardings(id,employee_id,status,welcome_kit_status) VALUES
('00000000-0000-4000-8000-000000002222','00000000-0000-4000-8000-000000001111','in_progress','not_required');
INSERT INTO public.hr_employee_onboarding_items(onboarding_id,title,owner_kind,status)
SELECT '00000000-0000-4000-8000-000000002222',kind||s,kind,s FROM
  (VALUES ('employee','pending'),('manager','pending'),('employee','completed')) AS steps(kind,s);
\ir ../20261105_employee_onboarding_owner.sql
UPDATE public.employees SET user_id='00000000-0000-4000-8000-000000003333'
WHERE id='00000000-0000-4000-8000-000000001111';
INSERT INTO public.hr_employee_onboarding_items(onboarding_id,title,owner_kind)
VALUES ('00000000-0000-4000-8000-000000002222','restored','employee');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hr_employee_onboarding_items
      WHERE owner_user_id='00000000-0000-4000-8000-000000003333'
      AND title IN ('employeepending','restored')) <> 2 OR EXISTS (
      SELECT 1 FROM public.hr_employee_onboarding_items WHERE title IN ('managerpending','employeecompleted')
      AND owner_user_id IS NOT NULL) THEN RAISE EXCEPTION 'Incorrect onboarding ownership'; END IF;
END;
$$;
