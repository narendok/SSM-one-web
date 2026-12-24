\set ON_ERROR_STOP on
\ir assigned_onboarding_acceptance.sql
\ir ../20261107_assign_onboarding_it.sql
UPDATE public.hr_employee_onboardings SET status='in_progress' WHERE id='00000000-0000-4000-8000-000000002222';
INSERT INTO public.hr_employee_onboarding_items(id,onboarding_id,title,owner_kind)
VALUES('00000000-0000-4000-8000-000000005555','00000000-0000-4000-8000-000000002222','Laptop','it');
GRANT SELECT,UPDATE ON public.hr_employee_onboardings,public.hr_employee_onboarding_items TO authenticated;
GRANT SELECT ON public.employees TO authenticated;
GRANT INSERT ON public.activity_log TO authenticated;
INSERT INTO public.employees VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000006666','ACTIVE');
SET ROLE authenticated;
DO $$
DECLARE step uuid := '00000000-0000-4000-8000-000000005555'; target uuid := '00000000-0000-4000-8000-000000006666';
BEGIN
 BEGIN
   PERFORM public.assign_onboarding_it_step(step,NULL,target);
   RAISE EXCEPTION 'Unauthorized' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Onboarding management%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000062',true);
 IF public.assign_onboarding_it_step(step,NULL,target) IS DISTINCT FROM step THEN RAISE EXCEPTION 'Missing assignment'; END IF;
 BEGIN
   PERFORM public.assign_onboarding_it_step(step,NULL,target);
   RAISE EXCEPTION 'Stale owner' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Refresh%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',target::text,true);
 IF public.finish_my_onboarding_step(step) IS DISTINCT FROM step THEN RAISE EXCEPTION 'Handoff failed'; END IF;
END $$;
RESET ROLE;
