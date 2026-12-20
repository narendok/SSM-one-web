\set ON_ERROR_STOP on
-- Use only with a disposable PostgreSQL database.
\ir sales_signed_baseline_approval_acceptance.sql

ALTER TABLE public.departments ADD COLUMN name text NOT NULL DEFAULT 'Synthetic Engineering';
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_has_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text)
RETURNS boolean LANGUAGE sql AS $$
  SELECT public.fixture_has_permission(actor, permission)
    OR (actor = '00000000-0000-4000-8000-000000000050' AND permission = 'projects.create')
$$;

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, status text, project_type text,
  project_stage text, department_id uuid, drive_project_class text, customer_id uuid,
  opportunity_id uuid, requirement_baseline_id uuid, project_drive_node_id uuid
);
CREATE TABLE public.fixture_drive_roots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL);
CREATE FUNCTION public.fixture_provision_drive_root() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(current_setting('test.no_drive_root', true), '') <> 'yes' THEN
    INSERT INTO public.fixture_drive_roots (project_id) VALUES (NEW.id) RETURNING id INTO NEW.project_drive_node_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fixture_provision_drive_root BEFORE INSERT ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.fixture_provision_drive_root();

CREATE TABLE public.sales_project_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), baseline_id uuid NOT NULL UNIQUE,
  project_id uuid, status text, handover_notes text, initiated_at timestamptz, initiated_by uuid
);

\ir ../20261020_sales_project_start.sql
CREATE FUNCTION pg_temp.start_project(decision text DEFAULT 'RESEARCH_POC',
  request_key uuid DEFAULT '00000000-0000-4000-8000-000000000091')
RETURNS uuid LANGUAGE sql AS $$
  SELECT public.start_sales_project(
    current_setting('test.baseline_id')::uuid,
    '00000000-0000-4000-8000-000000000060',
    decision, 'Validate assumptions through Research/POC.', request_key
  )
$$;

SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF public.read_sales_project_start_eligibility(current_setting('test.baseline_id')::uuid) THEN
    RAISE EXCEPTION 'Client can see eligible project start';
  END IF;
END;
$$;
DO $$
BEGIN
  PERFORM pg_temp.start_project();
  RAISE EXCEPTION 'Client started a project' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Sales management and project creation permissions are required' THEN RAISE; END IF;
END;
$$;

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.start_project();
  RAISE EXCEPTION 'Stale baseline started a project' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'The exact signed baseline is no longer eligible to start' THEN RAISE; END IF;
END;
$$;

RESET ROLE;
UPDATE public.master_specifications SET current_version = 1;
SET ROLE authenticated;
DO $$
BEGIN
  IF NOT public.read_sales_project_start_eligibility(current_setting('test.baseline_id')::uuid) THEN
    RAISE EXCEPTION 'Eligible Sales project start was not visible';
  END IF;
END;
$$;
SET test.no_drive_root = 'yes';
DO $$
BEGIN
  PERFORM pg_temp.start_project();
  RAISE EXCEPTION 'Project started without a Drive root' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Project Drive provisioning did not return a root' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.projects) OR EXISTS (SELECT 1 FROM public.sales_project_handovers)
    OR EXISTS (SELECT 1 FROM public.sales_project_start_receipts)
    OR (SELECT status FROM public.requirement_baselines) <> 'active' THEN
    RAISE EXCEPTION 'Failure did not roll back project start';
  END IF;
END;
$$;

SET ROLE authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.list_my_sales_direct_pilot_reviews()) THEN
    RAISE EXCEPTION 'Sales can read technical assignments';
  END IF;
  IF public.read_sales_direct_pilot_readiness(current_setting('test.baseline_id')::uuid) THEN
    RAISE EXCEPTION 'Pilot showed as ready before review';
  END IF;
  BEGIN
    PERFORM pg_temp.start_project('DIRECT_PILOT');
    RAISE EXCEPTION 'Pilot started without reviewer evidence' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Direct Pilot requires a recorded decision and evidence from every applicable reviewer' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.record_sales_direct_pilot_review(current_setting('test.baseline_id')::uuid,
      '00000000-0000-4000-8000-000000000060', 'TEST-01', 'Reuse verified prior hardware design.');
    RAISE EXCEPTION 'Sales could impersonate technical reviewer' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'An assigned baseline reviewer is required' THEN RAISE; END IF;
  END;
END;
$$;

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_my_sales_direct_pilot_reviews()
    WHERE baseline_id = current_setting('test.baseline_id')::uuid AND reviewed_at IS NULL
  ) THEN RAISE EXCEPTION 'The assigned reviewer cannot read the pending decision'; END IF;
END;
$$;
SELECT public.record_sales_direct_pilot_review(current_setting('test.baseline_id')::uuid,
  '00000000-0000-4000-8000-000000000060', 'TEST-01', 'Reuse verified prior hardware design.');
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.list_my_sales_direct_pilot_reviews()
    WHERE baseline_id = current_setting('test.baseline_id')::uuid
      AND reviewed_at IS NOT NULL AND evidence_reference = 'TEST-01'
  ) THEN RAISE EXCEPTION 'The assigned reviewer cannot read back the saved decision'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT public.read_sales_direct_pilot_readiness(current_setting('test.baseline_id')::uuid) THEN
    RAISE EXCEPTION 'Eligible Pilot did not become ready after exact reviewer evidence';
  END IF;
END;
$$;
SET test.no_drive_root = 'no';
SELECT pg_temp.start_project(:'start_decision') AS project_id \gset
SET test.project_id = :'project_id';
SET test.start_decision = :'start_decision';
DO $$
BEGIN
  IF pg_temp.start_project(current_setting('test.start_decision')) IS DISTINCT FROM current_setting('test.project_id')::uuid THEN
    RAISE EXCEPTION 'Exact retry did not return the original project';
  END IF;
  PERFORM pg_temp.start_project('RESEARCH_POC', '00000000-0000-4000-8000-000000000092');
  RAISE EXCEPTION 'Second key started a second project' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An active locked requirement baseline is required' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.projects project
    JOIN public.fixture_drive_roots root ON root.id = project.project_drive_node_id AND root.project_id = project.id
    JOIN public.requirement_baselines baseline ON baseline.id = project.requirement_baseline_id
    JOIN public.sales_project_handovers handover ON handover.baseline_id = baseline.id AND handover.project_id = project.id
    JOIN public.sales_project_start_receipts receipt ON receipt.project_id = project.id AND receipt.handover_id = handover.id
    JOIN public.activity_log audit ON audit.entity_id = project.id AND audit.action = 'started'
    WHERE project.id = current_setting('test.project_id')::uuid
      AND baseline.status = 'project_initiated' AND handover.status = 'completed'
      AND receipt.decision = current_setting('test.start_decision') AND audit.after_data->>'decision' = receipt.decision
      AND (receipt.decision <> 'DIRECT_PILOT' OR audit.after_data #>> '{pilot_reviews,0,evidence_reference}' = 'TEST-01')
  ) OR (SELECT count(*) FROM public.projects) <> 1 OR (SELECT count(*) FROM public.fixture_drive_roots) <> 1
  THEN RAISE EXCEPTION 'Project, handover, root, baseline, receipt and audit did not commit together'; END IF;
END;
$$;

SELECT 'Explicit Sales Project Start acceptance passed' AS result;
