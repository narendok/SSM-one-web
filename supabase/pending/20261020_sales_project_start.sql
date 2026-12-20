-- Pending Project Start transaction. Install after the signed baseline approval package.
-- Research/POC and direct Pilot are supported. A direct Pilot requires a
-- prerequisite decision from the applicable reviewers before it can be offered.
BEGIN;

CREATE TABLE public.sales_project_start_receipts (
  request_key uuid PRIMARY KEY,
  baseline_id uuid NOT NULL UNIQUE REFERENCES public.requirement_baselines(id),
  project_id uuid NOT NULL UNIQUE REFERENCES public.projects(id),
  handover_id uuid NOT NULL UNIQUE REFERENCES public.sales_project_handovers(id),
  actor_id uuid NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments(id),
  decision text NOT NULL CHECK (decision IN ('RESEARCH_POC', 'DIRECT_PILOT')),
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

CREATE TABLE public.sales_direct_pilot_reviews (
  baseline_id uuid NOT NULL REFERENCES public.requirement_baselines(id),
  department_id uuid NOT NULL REFERENCES public.departments(id),
  reviewer_id uuid NOT NULL,
  evidence_reference text NOT NULL CHECK (char_length(btrim(evidence_reference)) BETWEEN 3 AND 1000),
  justification text NOT NULL CHECK (char_length(btrim(justification)) BETWEEN 10 AND 4000),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (baseline_id, department_id)
);
ALTER TABLE public.sales_direct_pilot_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_direct_pilot_reviews FROM PUBLIC, anon, authenticated;

-- Match the assignments captured in the baseline with the still-current assignments.
CREATE FUNCTION public.sales_direct_pilot_reviewers(p_baseline public.requirement_baselines)
RETURNS TABLE(department_id uuid, reviewer_id uuid) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT DISTINCT current_review.department_id, current_review.reviewer_user_id
  FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(p_baseline.requirement_snapshot->'feasibility_reviews') = 'array'
      THEN p_baseline.requirement_snapshot->'feasibility_reviews' ELSE '[]'::jsonb END
  ) AS snapshot(review)
  JOIN public.requirement_feasibility_reviews current_review
    ON current_review.id::text = snapshot.review->>'id'
    AND current_review.department_id::text = snapshot.review->>'department_id'
    AND current_review.reviewer_user_id::text = snapshot.review->>'reviewer_user_id'
    AND current_review.source_revision_id::text = p_baseline.requirement_snapshot->>'source_revision_id'
    AND current_review.master_specification_version_id::text = p_baseline.requirement_snapshot->>'master_specification_version_id'
    AND current_review.status IN ('feasible', 'feasible_with_conditions')
  JOIN public.departments department ON department.id = current_review.department_id AND department.is_active
  JOIN public.employees employee ON employee.user_id = current_review.reviewer_user_id
    AND employee.employment_status = 'ACTIVE'
  JOIN public.employee_departments membership ON membership.employee_id = employee.id
    AND membership.department_id = department.id
$$;
REVOKE ALL ON FUNCTION public.sales_direct_pilot_reviewers(public.requirement_baselines)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_my_sales_direct_pilot_reviews()
RETURNS TABLE (
  baseline_id uuid, baseline_number text, department_id uuid, department_name text,
  requirement_title text, evidence_reference text, justification text, reviewed_at timestamptz
) LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT baseline.id, baseline.baseline_number, reviewer.department_id, department.name,
    requirement.title, saved.evidence_reference, saved.justification, saved.reviewed_at
  FROM public.requirement_baselines baseline
  JOIN public.customer_requirements requirement ON requirement.id = baseline.requirement_id
    AND requirement.current_revision = baseline.revision_number
  JOIN LATERAL public.sales_direct_pilot_reviewers(baseline) reviewer
    ON reviewer.reviewer_id = auth.uid()
  JOIN public.departments department ON department.id = reviewer.department_id
  LEFT JOIN public.sales_direct_pilot_reviews saved
    ON saved.baseline_id = baseline.id AND saved.department_id = reviewer.department_id
    AND saved.reviewer_id = reviewer.reviewer_id
  WHERE baseline.status = 'active'
    AND public.sales_project_start_has_signed_source(baseline, requirement)
  ORDER BY baseline.approved_at DESC, baseline.id, reviewer.department_id
$$;
REVOKE ALL ON FUNCTION public.list_my_sales_direct_pilot_reviews() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_sales_direct_pilot_reviews() TO authenticated;

CREATE FUNCTION public.record_sales_direct_pilot_review(
  p_baseline uuid, p_department uuid, p_evidence_reference text, p_justification text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_baseline public.requirement_baselines%ROWTYPE;
  v_requirement public.customer_requirements%ROWTYPE;
BEGIN
  SELECT * INTO v_baseline FROM public.requirement_baselines WHERE id = p_baseline FOR UPDATE;
  IF NOT FOUND OR v_actor IS NULL OR v_baseline.status IS DISTINCT FROM 'active'
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_direct_pilot_reviewers(v_baseline) reviewer
      WHERE reviewer.department_id = p_department AND reviewer.reviewer_id = v_actor
    ) THEN
    RAISE EXCEPTION 'An assigned baseline reviewer is required';
  END IF;
  SELECT * INTO v_requirement FROM public.customer_requirements WHERE id = v_baseline.requirement_id FOR UPDATE;
  IF NOT FOUND OR v_requirement.current_revision IS DISTINCT FROM v_baseline.revision_number
    OR NOT public.sales_project_start_has_signed_source(v_baseline, v_requirement) THEN
    RAISE EXCEPTION 'The signed baseline revision is no longer current';
  END IF;
  INSERT INTO public.sales_direct_pilot_reviews (
    baseline_id, department_id, reviewer_id, evidence_reference, justification
  ) VALUES (p_baseline, p_department, v_actor, btrim(p_evidence_reference), btrim(p_justification))
  ON CONFLICT (baseline_id, department_id) DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (
      SELECT 1 FROM public.sales_direct_pilot_reviews review
      WHERE review.baseline_id = p_baseline AND review.department_id = p_department
        AND review.reviewer_id = v_actor AND review.evidence_reference = btrim(p_evidence_reference)
        AND review.justification = btrim(p_justification)
    ) THEN RETURN true; END IF;
    RAISE EXCEPTION 'A different Pilot decision already exists for this department and baseline';
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.record_sales_direct_pilot_review(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_sales_direct_pilot_review(uuid, uuid, text, text) TO authenticated;

CREATE FUNCTION public.sales_direct_pilot_evidence(p_baseline public.requirement_baselines)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_baseline.requirement_snapshot->'applicable_workstreams') = 'array'
      AND jsonb_array_length(p_baseline.requirement_snapshot->'applicable_workstreams') > 0
      AND count(*) = jsonb_array_length(p_baseline.requirement_snapshot->'applicable_workstreams')
    THEN jsonb_agg(to_jsonb(recommendation) ORDER BY recommendation.department_id)
  END
  FROM public.sales_direct_pilot_reviewers(p_baseline) reviewer
  JOIN public.sales_direct_pilot_reviews recommendation
    ON recommendation.baseline_id = p_baseline.id
    AND recommendation.department_id = reviewer.department_id
    AND recommendation.reviewer_id = reviewer.reviewer_id
$$;
REVOKE ALL ON FUNCTION public.sales_direct_pilot_evidence(public.requirement_baselines)
  FROM PUBLIC, anon, authenticated;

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

CREATE FUNCTION public.read_sales_direct_pilot_readiness(p_baseline uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN public.read_sales_project_start_eligibility(p_baseline)
    THEN EXISTS (
      SELECT 1 FROM public.requirement_baselines baseline
      WHERE baseline.id = p_baseline AND public.sales_direct_pilot_evidence(baseline) IS NOT NULL
    )
    ELSE false
  END
$$;
REVOKE ALL ON FUNCTION public.read_sales_direct_pilot_readiness(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_sales_direct_pilot_readiness(uuid) TO authenticated;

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
  v_pilot_evidence jsonb;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'sales.manage'), false)
    OR NOT COALESCE(public.has_permission(v_actor, 'projects.create'), false) THEN
    RAISE EXCEPTION 'Sales management and project creation permissions are required';
  END IF;
  IF p_baseline IS NULL OR p_department IS NULL OR p_request_key IS NULL
    OR p_decision IS NULL OR p_decision NOT IN ('RESEARCH_POC', 'DIRECT_PILOT')
    OR v_notes IS NULL OR char_length(v_notes) NOT BETWEEN 3 AND 4000 THEN
    RAISE EXCEPTION 'A baseline, owning department and explicit start decision are required';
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

  IF p_decision = 'DIRECT_PILOT' THEN
    PERFORM 1
    FROM public.requirement_feasibility_reviews review
    WHERE review.source_revision_id::text = v_baseline.requirement_snapshot->>'source_revision_id'
    ORDER BY review.id FOR SHARE;
    v_pilot_evidence := public.sales_direct_pilot_evidence(v_baseline);
    IF v_pilot_evidence IS NULL THEN
      RAISE EXCEPTION 'Direct Pilot requires a recorded decision and evidence from every applicable reviewer';
    END IF;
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
      'drive_root_id', v_drive_root, 'decision', p_decision, 'pilot_reviews', v_pilot_evidence, 'request_key', p_request_key)
  );
  RETURN v_project;
END;
$$;
REVOKE ALL ON FUNCTION public.start_sales_project(uuid, uuid, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_sales_project(uuid, uuid, text, text, uuid) TO authenticated;
COMMIT;
