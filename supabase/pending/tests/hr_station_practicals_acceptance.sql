\set ON_ERROR_STOP on
\ir hr_skill_baselines_acceptance.sql
CREATE TABLE public.workstations(id uuid PRIMARY KEY, workstation_code text DEFAULT 'EOL-01');
ALTER TABLE public.departments ADD COLUMN code text, ADD COLUMN department_lead_user_id uuid;
INSERT INTO public.workstations VALUES ('00000000-0000-4000-8000-000000000001');
INSERT INTO public.departments(id,code,department_lead_user_id)
VALUES ('00000000-0000-4000-8000-000000000002','QA','00000000-0000-4000-8000-000000000003');
INSERT INTO public.employees(id,user_id,employment_status) VALUES
(gen_random_uuid(),'00000000-0000-4000-8000-000000000003','ACTIVE'),
(gen_random_uuid(),'00000000-0000-4000-8000-000000000004','ACTIVE');
\ir ../20261106_hr_station_practicals.sql
ALTER TABLE public.employees ADD COLUMN display_name text, ADD COLUMN employee_code text;
\ir ../20261107_my_station_practicals.sql
CREATE FUNCTION pg_temp.expect_queue(expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT string_agg(reviewer||coalesce(evidence_ref,''),',') FROM public.my_station_practicals()) IS DISTINCT FROM expected
  THEN RAISE EXCEPTION 'Wrong station queue, expected %',expected; END IF;
END;
$$;
INSERT INTO public.hr_station_assessors VALUES ('00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000060','00000000-0000-4000-8000-000000000004',true);
CREATE FUNCTION pg_temp.sign(role_name text, ref text) RETURNS uuid LANGUAGE sql AS $$
 SELECT public.sign_station_practical('00000000-0000-4000-8000-000000000061',
 '00000000-0000-4000-8000-000000000001',ref,role_name)
$$;
CREATE FUNCTION pg_temp.denied(role_name text, ref text, reason text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.sign(role_name,ref);
  RAISE EXCEPTION 'Unexpected sign-off' USING ERRCODE='22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>reason THEN RAISE; END IF;
END;
$$;
SET ROLE authenticated;
SELECT pg_temp.expect_queue(NULL);
SELECT pg_temp.denied('L1','A','Assigned L1 required');
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
SELECT pg_temp.denied('QA','A','Matching L1 assessment required');
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000004';
SELECT pg_temp.expect_queue('L1');
SELECT pg_temp.sign('L1','A');
SELECT pg_temp.expect_queue(NULL);
SELECT pg_temp.sign('L1',' A ');
SELECT pg_temp.denied('QA','A','Independent QA lead required');
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
SELECT pg_temp.expect_queue('QAA');
SELECT pg_temp.denied('QA','B','Matching L1 assessment required');
RESET ROLE;
UPDATE public.employees SET employment_status='INACTIVE' WHERE user_id='00000000-0000-4000-8000-000000000004';
SET ROLE authenticated;
SELECT pg_temp.denied('QA','A','Active L1 required');
RESET ROLE;
UPDATE public.employees SET employment_status='ACTIVE' WHERE user_id='00000000-0000-4000-8000-000000000004';
SET ROLE authenticated;
SELECT pg_temp.sign('QA','A');
SELECT pg_temp.sign('QA','A');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hr_station_practicals WHERE qa_at IS NOT NULL AND qa_user_id<>l1_user_id)<>1
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type='station_practical')<>2
  THEN RAISE EXCEPTION 'Sign-off or audit mismatch'; END IF;
END;
$$;
SELECT pg_temp.expect_queue(NULL);
SELECT 'Station sign-off passed' AS result;
