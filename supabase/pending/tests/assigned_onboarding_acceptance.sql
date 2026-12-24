\set ON_ERROR_STOP on
\ir employee_onboarding_owner_acceptance.sql
ALTER TABLE public.hr_employee_onboarding_items ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ADD COLUMN completed_at timestamptz, ADD COLUMN completed_by_user_id uuid;
UPDATE public.hr_employee_onboarding_items SET id='00000000-0000-4000-8000-000000004444' WHERE title='restored';
\ir ../20261106_assigned_onboarding.sql
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000062';
DO $$
DECLARE step uuid := '00000000-0000-4000-8000-000000004444';
BEGIN
 IF EXISTS(SELECT FROM public.my_active_onboarding_steps(ARRAY[step])) OR public.finish_my_onboarding_step(step) IS NOT NULL THEN RAISE EXCEPTION 'Wrong owner'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000003333',true);
 IF NOT EXISTS(SELECT FROM public.my_active_onboarding_steps(ARRAY[step])) THEN RAISE EXCEPTION 'Missing'; END IF;
 IF public.finish_my_onboarding_step(step) IS DISTINCT FROM step THEN RAISE EXCEPTION 'Completion failed'; END IF;
 IF public.finish_my_onboarding_step(step) IS NOT NULL THEN RAISE EXCEPTION 'Duplicate write'; END IF;
END $$;
RESET ROLE;
UPDATE public.hr_employee_onboardings SET status='completed' WHERE id='00000000-0000-4000-8000-000000002222';
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000003333';
DO $$
BEGIN
 IF public.finish_my_onboarding_step((SELECT id FROM public.hr_employee_onboarding_items WHERE title='employeepending')) IS NOT NULL THEN RAISE EXCEPTION 'Closed'; END IF;
END $$;
