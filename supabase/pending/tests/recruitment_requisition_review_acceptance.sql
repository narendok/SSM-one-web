\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.hr_job_requisitions (id uuid PRIMARY KEY, created_by uuid, hiring_manager_user_id uuid,
  department_id uuid, status text NOT NULL DEFAULT 'draft');
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_hr_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT permission = 'recruitment.manage' AND actor IN ('00000000-0000-4000-8000-000000000050',
    '00000000-0000-4000-8000-000000000062')
$$;
INSERT INTO public.hr_job_requisitions VALUES ('00000000-0000-4000-8000-000000000090',
  '00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000062',
  '00000000-0000-4000-8000-000000000060','draft');
\ir ../20261102_recruitment_requisition_review.sql
CREATE FUNCTION pg_temp.advance(action text) RETURNS text LANGUAGE sql AS $$
  SELECT public.advance_recruitment_requisition('00000000-0000-4000-8000-000000000090', action, 'Fixture review note')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT pg_temp.advance('submit');
DO $$
BEGIN
  PERFORM pg_temp.advance('approve');
  RAISE EXCEPTION 'Owner was able to self-approve' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An independent reviewer must decide a submitted requisition' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
SELECT pg_temp.advance('return');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT pg_temp.advance('submit');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
SELECT pg_temp.advance('approve');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT status FROM public.hr_job_requisitions) <> 'approved'
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type = 'job_requisition') <> 4
  THEN RAISE EXCEPTION 'Requisition approval did not retain its complete decision history'; END IF;
END;
$$;
SELECT 'Recruitment requisition review passed' AS result;
