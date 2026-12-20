-- Pending Project Start transaction. Install after the signed baseline approval package.
-- Research/POC is the first supported decision. A direct Pilot requires its own
-- prerequisite decision from the applicable reviewers before it can be offered.
BEGIN;

CREATE TABLE public.sales_project_start_receipts (
  request_key uuid PRIMARY KEY,
  baseline_id uuid NOT NULL UNIQUE REFERENCES public.requirement_baselines(id),
  project_id uuid NOT NULL UNIQUE REFERENCES public.projects(id),
  handover_id uuid NOT NULL UNIQUE REFERENCES public.sales_project_handovers(id),
  actor_id uuid NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id),
  decision text NOT NULL CHECK (decision = 'RESEARCH_POC'),
  notes text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sales_project_start_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_project_start_receipts FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.sales_project_start_has_signed_source(
  p_baseline public.requirement_baselines, p_requirement public.customer_requirements
) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
  FROM public.master_specifications specification
  JOIN public.master_specification_versions version ON version.specification_id = specification.id
  JOIN public.sales_client_baseline_reviews signoff ON signoff.specification_version_id = version.id
  JOIN public.sales_baseline_approval_requests approval ON approval.baseline_id = p_baseline.id
  JOIN public.customer_requirement_revisions revision ON revision.id = approval.source_revision_id
  WHERE specification.opportunity_id = p_requirement.opportunity_id
    AND specification.customer_id = p_requirement.customer_id
    AND specification.current_version = version.version_number
    AND specification.status NOT IN ('archived', 'superseded')
    AND approval.master_specification_version_id = version.id
    AND approval.requirement_id = p_requirement.id
    AND revision.requirement_id = p_requirement.id
    AND revision.revision_number = p_baseline.revision_number
    AND p_baseline.requirement_snapshot #>> '{source_revision_id}' = revision.id::text
    AND p_baseline.requirement_snapshot #>> '{master_specification_version_id}' = version.id::text
    AND signoff.opportunity_id = p_requirement.opportunity_id
    AND signoff.customer_id = p_requirement.customer_id
    AND signoff.signed_at IS NOT NULL
    AND p_baseline.requirement_snapshot #>> '{client_signoff,review_id}' = signoff.id::text
    AND p_baseline.requirement_snapshot #>> '{client_signoff,signed_by}' = signoff.signed_by::text
    AND (p_baseline.requirement_snapshot #>> '{client_signoff,signed_at}')::timestamptz = signoff.signed_at
  FOR SHARE OF specification
  )
$$;
REVOKE ALL ON FUNCTION public.sales_project_start_has_signed_source(
  public.requirement_baselines, public.customer_requirements
) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.read_sales_project_start_eligibility(p_baseline uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_baseline public.requirement_baselines%ROWTYPE;
  v_requirement public.customer_requirements%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'sales.manage'), false)
    OR NOT COALESCE(public.has_permission(v_actor, 'projects.create'), false) THEN
    RETURN false;
  END IF;
  SELECT * INTO v_baseline FROM public.requirement_baselines WHERE id = p_baseline;
  IF NOT FOUND OR v_baseline.status IS DISTINCT FROM 'active'
    OR v_baseline.approved_by IS NULL OR v_baseline.approved_at IS NULL THEN
    RETURN false;
  END IF;
  SELECT * INTO v_requirement FROM public.customer_requirements WHERE id = v_baseline.requirement_id;
  IF NOT FOUND OR v_requirement.current_revision IS DISTINCT FROM v_baseline.revision_number THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.sales_opportunities
    WHERE id = v_requirement.opportunity_id AND customer_id = v_requirement.customer_id
  ) AND public.sales_project_start_has_signed_source(v_baseline, v_requirement)
    AND NOT EXISTS (SELECT 1 FROM public.projects WHERE opportunity_id = v_requirement.opportunity_id
      OR requirement_baseline_id = v_baseline.id)
    AND NOT EXISTS (SELECT 1 FROM public.sales_project_handovers WHERE baseline_id = v_baseline.id);
END;
$$;
REVOKE ALL ON FUNCTION public.read_sales_project_start_eligibility(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_sales_project_start_eligibility(uuid) TO authenticated;

CREATE FUNCTION public.start_sales_project(
  p_baseline uuid, p_department uuid, p_decision text, p_notes text, p_request_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_notes text := btrim(p_notes);
  v_receipt public.sales_project_start_receipts%ROWTYPE;
  v_baseline public.requirement_baselines%ROWTYPE;
  v_requirement public.customer_requirements%ROWTYPE;
  v_project uuid;
  v_handover uuid;
  v_drive_root uuid;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'sales.manage'), false)
    OR NOT COALESCE(public.has_permission(v_actor, 'projects.create'), false) THEN
    RAISE EXCEPTION 'Sales management and project creation permissions are required';
  END IF;
  IF p_baseline IS NULL OR p_department IS NULL OR p_request_key IS NULL
    OR p_decision IS DISTINCT FROM 'RESEARCH_POC'
    OR v_notes IS NULL OR char_length(v_notes) NOT BETWEEN 3 AND 4000 THEN
    RAISE EXCEPTION 'A baseline, owning department and explicit Research/POC decision are required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_key::text, 0));
  SELECT * INTO v_receipt FROM public.sales_project_start_receipts WHERE request_key = p_request_key;
  IF FOUND THEN
    IF v_receipt.actor_id = v_actor AND v_receipt.baseline_id = p_baseline
      AND v_receipt.department_id = p_department
      AND v_receipt.decision = p_decision AND v_receipt.notes = v_notes THEN
      RETURN v_receipt.project_id;
    END IF;
    RAISE EXCEPTION 'The request key has already been used';
  END IF;

  SELECT * INTO v_baseline FROM public.requirement_baselines WHERE id = p_baseline FOR UPDATE;
  IF NOT FOUND OR v_baseline.status IS DISTINCT FROM 'active'
    OR v_baseline.approved_by IS NULL OR v_baseline.approved_at IS NULL THEN
    RAISE EXCEPTION 'An active locked requirement baseline is required';
  END IF;
  SELECT * INTO v_requirement FROM public.customer_requirements
  WHERE id = v_baseline.requirement_id FOR UPDATE;
  IF NOT FOUND OR v_requirement.current_revision IS DISTINCT FROM v_baseline.revision_number THEN
    RAISE EXCEPTION 'The approved requirement revision is no longer current';
  END IF;

  PERFORM 1 FROM public.sales_opportunities
  WHERE id = v_requirement.opportunity_id AND customer_id = v_requirement.customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The baseline opportunity and customer could not be confirmed'; END IF;

  -- Hold the current specification pointer through the write.
  IF NOT public.sales_project_start_has_signed_source(v_baseline, v_requirement) THEN
    RAISE EXCEPTION 'The exact signed baseline is no longer eligible to start';
  END IF;

  PERFORM 1 FROM public.departments WHERE id = p_department AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active owning department'; END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE opportunity_id = v_requirement.opportunity_id
    OR requirement_baseline_id = v_baseline.id)
    OR EXISTS (SELECT 1 FROM public.sales_project_handovers WHERE baseline_id = v_baseline.id) THEN
    RAISE EXCEPTION 'A project or handover already exists for this baseline or opportunity';
  END IF;

  -- Use the existing project insert defaults and Drive provisioning.
  INSERT INTO public.projects (
    name, status, project_type, project_stage, department_id, drive_project_class,
    customer_id, opportunity_id, requirement_baseline_id
  ) VALUES (
    v_requirement.title, 'active', 'CUSTOMER_PRODUCT_DEVELOPMENT', 'INITIATION',
    p_department, 'CLIENT', v_requirement.customer_id, v_requirement.opportunity_id, v_baseline.id
  ) RETURNING id INTO v_project;
  SELECT project_drive_node_id INTO v_drive_root FROM public.projects WHERE id = v_project;
  IF v_drive_root IS NULL THEN
    RAISE EXCEPTION 'Project Drive provisioning did not return a root';
  END IF;

  INSERT INTO public.sales_project_handovers (
    baseline_id, project_id, status, handover_notes, initiated_at, initiated_by
  ) VALUES (v_baseline.id, v_project, 'completed', v_notes, clock_timestamp(), v_actor)
  RETURNING id INTO v_handover;
  UPDATE public.requirement_baselines SET status = 'project_initiated' WHERE id = v_baseline.id;

  INSERT INTO public.sales_project_start_receipts (
    request_key, baseline_id, project_id, handover_id, actor_id, department_id, decision, notes
  ) VALUES (p_request_key, v_baseline.id, v_project, v_handover, v_actor, p_department, p_decision, v_notes);

  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_actor, 'sales', 'project', v_project, 'started', 'Started project from signed baseline.',
    jsonb_build_object('baseline_id', v_baseline.id, 'handover_id', v_handover,
      'drive_root_id', v_drive_root, 'decision', p_decision, 'request_key', p_request_key)
  );
  RETURN v_project;
END;
$$;
REVOKE ALL ON FUNCTION public.start_sales_project(uuid, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_sales_project(uuid, uuid, text, text, uuid) TO authenticated;
COMMIT;
