\set ON_ERROR_STOP on
-- Run only in a disposable local PostgreSQL database.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.projects (id uuid PRIMARY KEY, department_id uuid, status text, name text DEFAULT 'Fixture project');
CREATE TABLE public.project_process_stage_records (
  id uuid PRIMARY KEY, project_id uuid, status text, predecessor_record_id uuid,
  reviewer_employee_id uuid, handover_note text, updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.project_process_stage_records ADD COLUMN company_process_stage_id uuid,
  ADD COLUMN evidence_drive_node_id uuid, ADD COLUMN completed_at timestamptz, ADD COLUMN owner_employee_id uuid;
ALTER TABLE public.project_process_stage_records ADD COLUMN linked_task_id uuid,
  ADD COLUMN lifecycle_template_id uuid, ADD COLUMN lifecycle_template_version integer,
  ADD COLUMN lifecycle_template_stage_id uuid;
CREATE TYPE public.task_status AS ENUM ('todo', 'in_progress', 'in_review', 'blocked', 'done');
CREATE TABLE public.project_tasks (id uuid PRIMARY KEY, project_id uuid, lifecycle_source_key text, status public.task_status);
CREATE TABLE public.company_process_stages (id uuid PRIMARY KEY, requires_gated_handover boolean, owning_department_id uuid, reviewer_department_id uuid, stage_code text DEFAULT 'HW_02', title text DEFAULT 'Fixture stage');
ALTER TABLE public.employees ADD COLUMN display_name text;
CREATE TABLE public.project_team_members(project_id uuid, employee_id uuid);
CREATE TABLE public.drive_nodes (
  id uuid PRIMARY KEY, project_id uuid, department_id uuid, node_type text, is_trashed boolean,
  current_version integer, storage_path text, name text DEFAULT 'Fixture evidence'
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
INSERT INTO public.projects (id, department_id, status) VALUES ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000060', 'active');
INSERT INTO public.project_process_stage_records (id, project_id, status, reviewer_employee_id) VALUES
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000091', 'IN_PROGRESS', NULL),
  ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000091', 'NOT_STARTED', '00000000-0000-4000-8000-000000000061');
INSERT INTO public.project_stage_dependencies VALUES ('00000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000092');
INSERT INTO public.project_tasks VALUES
  ('00000000-0000-4000-8000-000000000097', '00000000-0000-4000-8000-000000000091', 'lifecycle:00000000-0000-4000-8000-000000000098:1:00000000-0000-4000-8000-000000000099', 'todo'),
  ('00000000-0000-4000-8000-000000000100', '00000000-0000-4000-8000-000000000091', NULL, 'todo');
UPDATE public.project_process_stage_records
SET linked_task_id = CASE WHEN status = 'NOT_STARTED' THEN '00000000-0000-4000-8000-000000000097'::uuid ELSE '00000000-0000-4000-8000-000000000100'::uuid END,
  lifecycle_template_id = '00000000-0000-4000-8000-000000000098', lifecycle_template_version = 1,
  lifecycle_template_stage_id = '00000000-0000-4000-8000-000000000099';
\ir ../20261024_project_stage_work_actions.sql
CREATE FUNCTION pg_temp.assert_generated_task_status(expected public.task_status)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM public.project_tasks WHERE id = '00000000-0000-4000-8000-000000000097') IS DISTINCT FROM expected
    OR (SELECT status FROM public.project_tasks WHERE id = '00000000-0000-4000-8000-000000000100') IS DISTINCT FROM 'todo'::public.task_status THEN
    RAISE EXCEPTION 'Generated task status must be % and manual task must stay unchanged', expected;
  END IF;
END;
$$;
SELECT updated_at AS before_start FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000093' \gset
SET test.stage_before = :'before_start';
GRANT SELECT, UPDATE ON public.project_tasks TO authenticated;
SET ROLE authenticated;
DO $$
BEGIN
  UPDATE public.project_tasks SET status = 'done' WHERE id = '00000000-0000-4000-8000-000000000097';
  RAISE EXCEPTION 'Generated task was closed ahead of review' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Change this task status from the project Lifecycle' THEN RAISE; END IF;
END;
$$;
DO $$
BEGIN
  UPDATE public.project_tasks SET project_id = NULL WHERE id = '00000000-0000-4000-8000-000000000097';
  RAISE EXCEPTION 'Generated task was detached from its project' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Generated task lineage cannot be changed' THEN RAISE; END IF;
END;
$$;
UPDATE public.project_tasks SET status = 'done' WHERE id = '00000000-0000-4000-8000-000000000100';
UPDATE public.project_tasks SET status = 'todo' WHERE id = '00000000-0000-4000-8000-000000000100';
RESET ROLE;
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
SELECT pg_temp.assert_generated_task_status('todo');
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
SELECT pg_temp.assert_generated_task_status('in_progress');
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
SELECT pg_temp.assert_generated_task_status('in_review');
SELECT 'Stage work actions passed' AS result;

INSERT INTO public.company_process_stages (id, requires_gated_handover) VALUES ('00000000-0000-4000-8000-000000000094', true);
UPDATE public.project_process_stage_records SET company_process_stage_id = '00000000-0000-4000-8000-000000000094'
WHERE id = '00000000-0000-4000-8000-000000000093';
INSERT INTO public.drive_nodes (id, project_id, department_id, node_type, is_trashed, current_version, storage_path) VALUES (
  '00000000-0000-4000-8000-000000000096', '00000000-0000-4000-8000-000000000091',
  '00000000-0000-4000-8000-000000000060', 'FILE', false, 2, 'fixture.pdf'
);
SELECT updated_at AS before_decision FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000093' \gset
SET test.before_decision = :'before_decision';
CREATE FUNCTION pg_temp.decide(version integer)
RETURNS text LANGUAGE sql AS $$
  SELECT public.review_project_stage_work('00000000-0000-4000-8000-000000000091',
    '00000000-0000-4000-8000-000000000093', 'COMPLETE', current_setting('test.before_decision')::timestamptz,
    'Verified bench report.', '00000000-0000-4000-8000-000000000096', version)
$$;
SET ROLE authenticated;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.list_my_project_stage_review_ids('00000000-0000-4000-8000-000000000091')) THEN
    RAISE EXCEPTION 'Missing assigned stage review';
  END IF;
  PERFORM pg_temp.decide(2);
  RAISE EXCEPTION 'Gated stage completed directly' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'This stage requires a governed handover before completion' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.company_process_stages SET requires_gated_handover = false;
SET ROLE authenticated;
DO $$
BEGIN
  PERFORM pg_temp.decide(1);
  RAISE EXCEPTION 'Obsolete evidence revision accepted' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Select the current revision of an accessible project evidence file' THEN RAISE; END IF;
END;
$$;
SELECT pg_temp.decide(2);
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.project_process_stage_records record
    JOIN public.activity_log audit ON audit.entity_id = record.id AND audit.action = 'complete'
    WHERE record.status = 'COMPLETE' AND record.completed_at IS NOT NULL
      AND record.evidence_drive_node_id = '00000000-0000-4000-8000-000000000096'
      AND audit.after_data->>'evidence_version' = '2'
  ) THEN RAISE EXCEPTION 'Completion and exact evidence revision did not persist'; END IF;
END;
$$;
SELECT pg_temp.assert_generated_task_status('done');
SELECT 'Stage reviewer decision passed' AS result;

UPDATE public.company_process_stages SET requires_gated_handover = true;
UPDATE public.project_process_stage_records SET status = 'IN_REVIEW'
WHERE id = '00000000-0000-4000-8000-000000000093';
UPDATE public.project_tasks SET status = 'in_review' WHERE id = '00000000-0000-4000-8000-000000000097';
SELECT updated_at AS before_handover FROM public.project_process_stage_records
WHERE id = '00000000-0000-4000-8000-000000000093' \gset
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO stage_fixture_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.stage_fixture_permission(actor,permission) OR
    (actor IN ('00000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000062') AND permission = 'projects.manage')
$$;
CREATE OR REPLACE FUNCTION public.can_access_department_drive(actor uuid, department uuid, project uuid)
RETURNS boolean LANGUAGE sql AS $$
  SELECT actor IN ('00000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000062')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
SELECT public.review_project_stage_work('00000000-0000-4000-8000-000000000091',
  '00000000-0000-4000-8000-000000000093', 'PROPOSE_HANDOVER', :'before_handover',
  'Reviewed pilot readiness.', '00000000-0000-4000-8000-000000000096', 2);
CREATE FUNCTION pg_temp.accept_handover()
RETURNS boolean LANGUAGE sql AS $$
  SELECT public.accept_project_stage_handover('00000000-0000-4000-8000-000000000091',
    '00000000-0000-4000-8000-000000000093', 'Accepted verified handover.', true)
$$;
DO $$
BEGIN
  PERFORM pg_temp.accept_handover();
  RAISE EXCEPTION 'Reviewer accepted own handover' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'A different authorized person must accept the requested handover' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
SELECT pg_temp.assert_generated_task_status('in_review');
UPDATE public.drive_nodes SET current_version = 3;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.accept_handover();
  RAISE EXCEPTION 'Manager accepted obsolete evidence' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The handed-over evidence revision is no longer available' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
UPDATE public.drive_nodes SET current_version = 2;
SET ROLE authenticated;
SELECT pg_temp.accept_handover();
SELECT pg_temp.accept_handover();
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.project_process_stage_records record
    JOIN public.project_stage_handover_requests handover ON handover.stage_record_id = record.id
    WHERE record.status = 'HANDED_OVER' AND handover.evidence_version = 2
      AND handover.accepted_by IS DISTINCT FROM handover.requested_by AND handover.accepted_at IS NOT NULL
  ) OR (SELECT count(*) FROM public.activity_log WHERE action = 'handover_accepted') <> 1
  THEN RAISE EXCEPTION 'Gated handover did not record exactly one acceptance'; END IF;
END;
$$;
SELECT pg_temp.assert_generated_task_status('done');
SELECT 'Gated handover acceptance passed' AS result;

UPDATE public.project_process_stage_records SET status = 'NOT_STARTED', reviewer_employee_id = NULL,
  company_process_stage_id = '00000000-0000-4000-8000-000000000094'
WHERE id = '00000000-0000-4000-8000-000000000092';
INSERT INTO public.employees (id, user_id, employment_status, display_name)
VALUES ('00000000-0000-4000-8000-000000000063', '00000000-0000-4000-8000-000000000050', 'ACTIVE', 'Project owner');
INSERT INTO public.project_team_members VALUES
  ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000063'),
  ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000061');
UPDATE public.company_process_stages SET reviewer_department_id = '00000000-0000-4000-8000-000000000060';
SELECT updated_at AS before_assignment FROM public.project_process_stage_records WHERE id = '00000000-0000-4000-8000-000000000092' \gset
SET test.before_assignment = :'before_assignment';
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
CREATE FUNCTION pg_temp.assign_people(owner uuid, reviewer uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.assign_project_stage_people('00000000-0000-4000-8000-000000000091',
    '00000000-0000-4000-8000-000000000092',owner,reviewer,current_setting('test.before_assignment')::timestamptz)
$$;
DO $$
BEGIN
  PERFORM pg_temp.assign_people('00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000063');
  RAISE EXCEPTION 'Wrong reviewer department was allowed' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Select eligible project team members for the assigned stage departments' THEN RAISE; END IF;
END;
$$;
SELECT pg_temp.assign_people('00000000-0000-4000-8000-000000000063','00000000-0000-4000-8000-000000000061');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.project_process_stage_records
    WHERE id = '00000000-0000-4000-8000-000000000092'
      AND owner_employee_id = '00000000-0000-4000-8000-000000000063'
      AND reviewer_employee_id = '00000000-0000-4000-8000-000000000061'
  ) OR (SELECT count(*) FROM public.activity_log WHERE action = 'people_assigned') <> 1 THEN
    RAISE EXCEPTION 'Active stage team and audit did not save';
  END IF;
END;
$$;
SELECT 'Stage assignment acceptance passed' AS result;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_my_project_lifecycle_work()
    WHERE action = 'OWNER_WORK' AND stage_record_id = '00000000-0000-4000-8000-000000000092'
  ) OR EXISTS (
    SELECT 1 FROM public.list_my_project_lifecycle_work() WHERE stage_status = 'HANDED_OVER'
  ) THEN RAISE EXCEPTION 'Incorrect owner lifecycle queue'; END IF;
END;
$$;
RESET ROLE;
UPDATE public.project_process_stage_records SET status = 'IN_REVIEW'
WHERE id = '00000000-0000-4000-8000-000000000092';
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_my_project_lifecycle_work()
    WHERE action = 'REVIEW' AND stage_record_id = '00000000-0000-4000-8000-000000000092'
  ) THEN RAISE EXCEPTION 'Missing assigned stage review in queue'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.list_my_project_lifecycle_work()) THEN RAISE EXCEPTION 'Unrelated caller can see lifecycle queue'; END IF;
END;
$$;
RESET ROLE;
SELECT 'Assigned Lifecycle work queue passed' AS result;
