\set ON_ERROR_STOP on
\ir finalize_employee_onboarding_acceptance.sql
CREATE FUNCTION public.can_manage_training(actor uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062'
$$;
\ir ../20261105_hr_skill_baselines.sql
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.hr_skill_baselines) THEN RAISE EXCEPTION 'Historical onboarding changed'; END IF;
END;
$$;
INSERT INTO public.hr_employee_onboardings(id,employee_id,status,welcome_kit_status)
VALUES ('00000000-0000-4000-8000-000000000081','00000000-0000-4000-8000-000000000061','not_started','pending');
UPDATE public.hr_employee_onboardings SET status='in_progress' WHERE status='not_started';
UPDATE public.hr_employee_onboardings SET status=status WHERE status='in_progress';
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.hr_skill_baselines) THEN RAISE EXCEPTION 'Baseline disclosed'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hr_skill_baselines WHERE status='TRAINEE_SUPERVISED'
    AND onboarding_id='00000000-0000-4000-8000-000000000081') <> 1 THEN RAISE EXCEPTION 'Baseline missing'; END IF;
  BEGIN
    DELETE FROM public.hr_skill_baselines;
    RAISE EXCEPTION 'Unexpected baseline delete';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;
SELECT 'Supervised baseline passed' AS result;
INSERT INTO public.employees(id,employment_status) VALUES ('00000000-0000-4000-8000-000000000071','INVITED');
INSERT INTO public.hr_employee_onboardings(id,employee_id,status,welcome_kit_status)
VALUES ('00000000-0000-4000-8000-000000000082','00000000-0000-4000-8000-000000000071','in_progress','pending');
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.hr_skill_baselines WHERE employee_id='00000000-0000-4000-8000-000000000071'
    AND onboarding_id='00000000-0000-4000-8000-000000000082' AND status='TRAINEE_SUPERVISED')
    THEN RAISE EXCEPTION 'No baseline at launch'; END IF;
END;
$$;
SELECT 'Direct launch passed' AS result;
