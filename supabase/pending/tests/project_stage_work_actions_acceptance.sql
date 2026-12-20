\set ON_ERROR_STOP on
-- Run only in a disposable local PostgreSQL database.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.projects (id uuid PRIMARY KEY, department_id uuid, status text);
CREATE TABLE public.project_process_stage_records (
  id uuid PRIMARY KEY, project_id uuid, status text, predecessor_record_id uuid,
  reviewer_employee_id uuid, handover_note text, updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.project_stage_dependencies (project_stage_record_id uuid, predecessor_stage_record_id uuid);
CREATE FUNCTION public.can_access_department_drive(actor uuid, department uuid, project uuid)
RETURNS boolean LANGUAGE sql AS $$ SELECT actor = '00000000-0000-4000-8000-000000000062' $$;
CREATE FUNCTION public.has_any_permission(actor uuid, permissions text[])
RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(permissions) permission WHERE public.has_permission(actor, permission))
$$;
CREATE FUNCTION public.fixture_stage_timestamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END;
$$;
CREATE TRIGGER stage_timestamp BEFORE UPDATE ON public.project_process_stage_records
  FOR EACH ROW EXECUTE FUNCTION public.fixture_stage_timestamp();
INSERT INTO public.projects VALUES ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000060', 'active');
INSERT INTO public.project_process_stage_records (id, project_id, status, reviewer_employee_id) VALUES
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000091', 'IN_PROGRESS', NULL),
  ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000091', 'NOT_STARTED', '00000000-0000-4000-8000-000000000061');
INSERT INTO public.project_stage_dependencies VALUES ('00000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000092');
\ir ../20261024_project_stage_work_actions.sql
SELECT updated_at AS before_start FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000093' \gset
SET test.stage_before = :'before_start';
CREATE FUNCTION pg_temp.advance(action text, updated_at timestamptz, note text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT public.advance_project_stage_work('00000000-0000-4000-8000-000000000091',
    '00000000-0000-4000-8000-000000000093', action, updated_at, note);
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  PERFORM pg_temp.advance('START', current_setting('test.stage_before')::timestamptz);
  RAISE EXCEPTION 'Stage started before predecessor finished' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Recorded predecessor stages must finish before work can start' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.project_process_stage_records SET status = 'COMPLETE' WHERE id = '00000000-0000-4000-8000-000000000092';
SET ROLE authenticated;
SELECT pg_temp.advance('START', current_setting('test.stage_before')::timestamptz);
SELECT pg_temp.advance('START', current_setting('test.stage_before')::timestamptz);
DO $$
BEGIN
  PERFORM pg_temp.advance('SUBMIT_REVIEW', current_setting('test.stage_before')::timestamptz, 'Scope evidence attached.');
  RAISE EXCEPTION 'Submission changed a stale stage' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The stage was updated. Reload it before trying again' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
SELECT updated_at AS before_submit FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000093' \gset
SET ROLE authenticated;
SELECT pg_temp.advance('SUBMIT_REVIEW', :'before_submit', 'Scope evidence attached.');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000093'
    AND status = 'IN_REVIEW' AND handover_note = 'Scope evidence attached.')
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type = 'project_process_stage') <> 2
  THEN RAISE EXCEPTION 'Stage status and audit did not persist exactly once'; END IF;
END;
$$;
SELECT 'Stage work actions passed' AS result;
