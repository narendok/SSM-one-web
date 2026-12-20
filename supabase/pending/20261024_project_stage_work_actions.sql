-- Pending lifecycle action. Completion and gated handover use separate review controls.
BEGIN;
CREATE FUNCTION public.lifecycle_task_status_for_stage(p_stage_status text)
RETURNS public.task_status LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE p_stage_status
    WHEN 'NOT_STARTED' THEN 'todo'::public.task_status
    WHEN 'IN_PROGRESS' THEN 'in_progress'::public.task_status
    WHEN 'IN_REVIEW' THEN 'in_review'::public.task_status
    WHEN 'COMPLETE' THEN 'done'::public.task_status
    WHEN 'HANDED_OVER' THEN 'done'::public.task_status
  END
$$;
REVOKE ALL ON FUNCTION public.lifecycle_task_status_for_stage(text) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.guard_generated_lifecycle_task_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.lifecycle_source_key IS DISTINCT FROM OLD.lifecycle_source_key
    OR (OLD.lifecycle_source_key IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id) THEN
    RAISE EXCEPTION 'Generated task lineage cannot be changed';
  END IF;
  IF OLD.lifecycle_source_key IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status
    AND NOT EXISTS (
      SELECT 1 FROM public.project_process_stage_records stage
      WHERE stage.linked_task_id = OLD.id AND stage.project_id = OLD.project_id
        AND OLD.lifecycle_source_key = concat('lifecycle:', stage.lifecycle_template_id, ':',
          stage.lifecycle_template_version, ':', stage.lifecycle_template_stage_id)
        AND public.lifecycle_task_status_for_stage(stage.status) = NEW.status
    ) THEN
    RAISE EXCEPTION 'Change this task status from the project Lifecycle';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_generated_lifecycle_task_update() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_generated_lifecycle_task_update
BEFORE UPDATE OF status, project_id, lifecycle_source_key ON public.project_tasks
FOR EACH ROW EXECUTE FUNCTION public.guard_generated_lifecycle_task_update();

CREATE FUNCTION public.sync_lifecycle_task_status(
  p_record public.project_process_stage_records, p_stage_status text
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_task_status public.task_status;
BEGIN
  v_task_status := public.lifecycle_task_status_for_stage(p_stage_status);
  IF v_task_status IS NOT NULL AND p_record.linked_task_id IS NOT NULL
    AND p_record.lifecycle_template_id IS NOT NULL AND p_record.lifecycle_template_version IS NOT NULL
    AND p_record.lifecycle_template_stage_id IS NOT NULL THEN
    UPDATE public.project_tasks task
    SET status = v_task_status
    WHERE task.id = p_record.linked_task_id AND task.project_id = p_record.project_id
      AND task.lifecycle_source_key = concat('lifecycle:', p_record.lifecycle_template_id, ':',
        p_record.lifecycle_template_version, ':', p_record.lifecycle_template_stage_id)
      AND task.status IS DISTINCT FROM v_task_status;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_lifecycle_task_status(public.project_process_stage_records, text)
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.advance_project_stage_work(
  p_project uuid, p_record uuid, p_action text, p_expected_updated_at timestamptz, p_note text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_project public.projects%ROWTYPE;
  v_record public.project_process_stage_records%ROWTYPE;
  v_target text;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_any_permission(v_actor, ARRAY['projects.manage','engineering.manage']), false)
    OR p_action IS NULL OR p_action NOT IN ('START', 'SUBMIT_REVIEW') OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'Project stage action is unavailable';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project FOR UPDATE;
  IF NOT FOUND OR v_project.status IS DISTINCT FROM 'active'
    OR NOT COALESCE(public.can_access_department_drive(v_actor, v_project.department_id, v_project.id), false) THEN
    RAISE EXCEPTION 'An accessible active project is required';
  END IF;
  SELECT * INTO v_record FROM public.project_process_stage_records
  WHERE id = p_record AND project_id = v_project.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected project stage is unavailable'; END IF;
  v_target := CASE p_action WHEN 'START' THEN 'IN_PROGRESS' ELSE 'IN_REVIEW' END;
  IF v_record.status = v_target AND (p_action = 'START' OR v_record.handover_note = btrim(p_note)) THEN
    RETURN v_target;
  END IF;
  IF v_record.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'The stage was updated. Reload it before trying again';
  END IF;

  IF p_action = 'START' THEN
    IF v_record.status <> 'NOT_STARTED' THEN RAISE EXCEPTION 'Only a pending stage can start'; END IF;
    IF EXISTS (
      SELECT 1 FROM (
        SELECT v_record.predecessor_record_id AS id WHERE v_record.predecessor_record_id IS NOT NULL
        UNION
        SELECT dependency.predecessor_stage_record_id FROM public.project_stage_dependencies dependency
        WHERE dependency.project_stage_record_id = v_record.id
      ) predecessor
      LEFT JOIN public.project_process_stage_records prior ON prior.id = predecessor.id AND prior.project_id = v_project.id
      WHERE prior.id IS NULL OR prior.status NOT IN ('HANDED_OVER','COMPLETE')
    ) THEN RAISE EXCEPTION 'Recorded predecessor stages must finish before work can start'; END IF;
  ELSE
    IF v_record.status <> 'IN_PROGRESS' OR p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 3 AND 4000 THEN
      RAISE EXCEPTION 'Work in progress and a review note are required';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.employees reviewer WHERE reviewer.id = v_record.reviewer_employee_id
        AND reviewer.employment_status = 'ACTIVE' AND reviewer.user_id IS NOT NULL
    ) THEN RAISE EXCEPTION 'An active assigned reviewer is required'; END IF;
  END IF;

  UPDATE public.project_process_stage_records
  SET status = v_target, handover_note = CASE WHEN p_action = 'SUBMIT_REVIEW' THEN btrim(p_note) ELSE handover_note END
  WHERE id = v_record.id;
  PERFORM public.sync_lifecycle_task_status(v_record, v_target);
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_actor, 'projects', 'project_process_stage', v_record.id, lower(p_action),
    'Recorded project stage transition.',
    jsonb_build_object('project_id', v_project.id, 'from_status', v_record.status, 'to_status', v_target)
  );
  RETURN v_target;
END;
$$;
REVOKE ALL ON FUNCTION public.advance_project_stage_work(uuid, uuid, text, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_project_stage_work(uuid, uuid, text, timestamptz, text) TO authenticated;

CREATE FUNCTION public.project_stage_work_available(p_project uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.has_any_permission(auth.uid(), ARRAY['projects.manage','engineering.manage'])
    AND EXISTS (
      SELECT 1 FROM public.projects project WHERE project.id = p_project AND project.status = 'active'
        AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
    )
$$;
REVOKE ALL ON FUNCTION public.project_stage_work_available(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_stage_work_available(uuid) TO authenticated;
CREATE TABLE public.project_stage_handover_requests (
  stage_record_id uuid PRIMARY KEY REFERENCES public.project_process_stage_records(id),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  evidence_node_id uuid NOT NULL REFERENCES public.drive_nodes(id),
  evidence_version integer NOT NULL CHECK (evidence_version > 0),
  requested_by uuid NOT NULL,
  request_note text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  accepted_by uuid,
  accepted_at timestamptz,
  CHECK ((accepted_by IS NULL) = (accepted_at IS NULL)),
  CHECK (accepted_by IS NULL OR accepted_by <> requested_by)
);
ALTER TABLE public.project_stage_handover_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_stage_handover_requests FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.review_project_stage_work(
  p_project uuid, p_record uuid, p_decision text, p_expected_updated_at timestamptz,
  p_note text, p_evidence uuid, p_evidence_version integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_project public.projects%ROWTYPE;
  v_record public.project_process_stage_records%ROWTYPE;
  v_evidence public.drive_nodes%ROWTYPE;
  v_gated boolean;
  v_target text;
BEGIN
  IF v_actor IS NULL OR p_decision IS NULL OR p_decision NOT IN ('COMPLETE','REQUEST_REWORK','PROPOSE_HANDOVER')
    OR p_expected_updated_at IS NULL OR p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 3 AND 4000 THEN
    RAISE EXCEPTION 'A review decision and note are required';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project FOR UPDATE;
  IF NOT FOUND OR v_project.status IS DISTINCT FROM 'active'
    OR NOT COALESCE(public.can_access_department_drive(v_actor, v_project.department_id, v_project.id), false) THEN
    RAISE EXCEPTION 'An accessible active project is required';
  END IF;
  SELECT * INTO v_record FROM public.project_process_stage_records
  WHERE id = p_record AND project_id = v_project.id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.employees reviewer WHERE reviewer.id = v_record.reviewer_employee_id
      AND reviewer.user_id = v_actor AND reviewer.employment_status = 'ACTIVE'
  ) THEN RAISE EXCEPTION 'Only the active assigned reviewer may decide this stage'; END IF;
  IF v_record.status IS DISTINCT FROM 'IN_REVIEW' OR v_record.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Reload the current stage in review before deciding';
  END IF;

  IF EXISTS (SELECT 1 FROM public.project_stage_handover_requests WHERE stage_record_id = v_record.id) THEN
    RAISE EXCEPTION 'This stage already has a recorded handover request';
  END IF;
  IF p_decision IN ('COMPLETE','PROPOSE_HANDOVER') THEN
    SELECT requires_gated_handover INTO v_gated FROM public.company_process_stages
    WHERE id = v_record.company_process_stage_id FOR SHARE;
    IF NOT FOUND OR v_gated IS DISTINCT FROM (p_decision = 'PROPOSE_HANDOVER') THEN
      RAISE EXCEPTION 'This stage requires a governed handover before completion';
    END IF;
    SELECT * INTO v_evidence FROM public.drive_nodes node
    WHERE node.id = p_evidence AND node.project_id = v_project.id AND node.node_type = 'FILE'
      AND NOT node.is_trashed AND node.current_version = p_evidence_version
      AND node.storage_path IS NOT NULL
      AND public.can_access_department_drive(v_actor, node.department_id, v_project.id)
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Select the current revision of an accessible project evidence file'; END IF;
    IF p_decision = 'PROPOSE_HANDOVER' THEN
      INSERT INTO public.project_stage_handover_requests (
        stage_record_id, project_id, evidence_node_id, evidence_version, requested_by, request_note
      ) VALUES (v_record.id, v_project.id, v_evidence.id, v_evidence.current_version, v_actor, btrim(p_note));
      INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
      VALUES (v_actor, 'projects', 'project_process_stage', v_record.id, 'handover_requested',
        'Requested gated stage handover.', jsonb_build_object('project_id', v_project.id,
          'evidence_node_id', v_evidence.id, 'evidence_version', v_evidence.current_version));
      RETURN 'HANDOVER_REQUESTED';
    END IF;
    v_target := 'COMPLETE';
  ELSE
    v_target := 'IN_PROGRESS';
  END IF;

  UPDATE public.project_process_stage_records
  SET status = v_target,
    evidence_drive_node_id = CASE WHEN v_target = 'COMPLETE' THEN v_evidence.id ELSE NULL END,
    completed_at = CASE WHEN v_target = 'COMPLETE' THEN clock_timestamp() ELSE NULL END
  WHERE id = v_record.id;
  PERFORM public.sync_lifecycle_task_status(v_record, v_target);

  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (
    v_actor, 'projects', 'project_process_stage', v_record.id, lower(p_decision),
    'Recorded assigned reviewer stage decision.',
    jsonb_build_object('project_id', v_project.id, 'from_status', 'IN_REVIEW', 'to_status', v_target,
      'review_note', btrim(p_note), 'evidence_node_id', v_evidence.id, 'evidence_version', v_evidence.current_version)
  );
  RETURN v_target;
END;
$$;
REVOKE ALL ON FUNCTION public.review_project_stage_work(uuid, uuid, text, timestamptz, text, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_project_stage_work(uuid, uuid, text, timestamptz, text, uuid, integer)
  TO authenticated;

CREATE FUNCTION public.list_my_project_stage_review_ids(p_project uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT record.id
  FROM public.project_process_stage_records record
  JOIN public.projects project ON project.id = record.project_id AND project.status = 'active'
  JOIN public.employees reviewer ON reviewer.id = record.reviewer_employee_id
    AND reviewer.user_id = auth.uid() AND reviewer.employment_status = 'ACTIVE'
  WHERE project.id = p_project AND record.status = 'IN_REVIEW'
    AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
$$;
REVOKE ALL ON FUNCTION public.list_my_project_stage_review_ids(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_project_stage_review_ids(uuid) TO authenticated;
CREATE FUNCTION public.list_project_stage_handover_actions(p_project uuid)
RETURNS TABLE(stage_record_id uuid, evidence_version integer, evidence_name text, request_note text, may_accept boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT handover.stage_record_id, handover.evidence_version, node.name, handover.request_note,
    handover.requested_by <> auth.uid() AND COALESCE(public.has_permission(auth.uid(), 'projects.manage'), false)
  FROM public.project_stage_handover_requests handover
  JOIN public.projects project ON project.id = handover.project_id AND project.status = 'active'
  LEFT JOIN public.drive_nodes node ON node.id = handover.evidence_node_id AND node.project_id = project.id
    AND NOT node.is_trashed AND node.current_version = handover.evidence_version
    AND public.can_access_department_drive(auth.uid(), node.department_id, project.id)
  WHERE project.id = p_project AND handover.accepted_at IS NULL AND auth.uid() IS NOT NULL
    AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
$$;

CREATE FUNCTION public.accept_project_stage_handover(p_project uuid, p_record uuid, p_note text, p_accept boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_project public.projects%ROWTYPE;
  v_record public.project_process_stage_records%ROWTYPE;
  v_handover public.project_stage_handover_requests%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor IS NULL OR p_accept IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'projects.manage'), false)
    OR p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 3 AND 4000 THEN
    RAISE EXCEPTION 'Project handover approval authority and a note are required';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project FOR UPDATE;
  IF NOT FOUND OR v_project.status IS DISTINCT FROM 'active'
    OR NOT COALESCE(public.can_access_department_drive(v_actor, v_project.department_id, v_project.id), false) THEN
    RAISE EXCEPTION 'An accessible active project is required';
  END IF;
  SELECT * INTO v_record FROM public.project_process_stage_records
  WHERE id = p_record AND project_id = p_project FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The project stage is unavailable'; END IF;
  SELECT * INTO v_handover FROM public.project_stage_handover_requests
  WHERE stage_record_id = p_record AND project_id = p_project FOR UPDATE;
  IF NOT FOUND OR v_handover.requested_by = v_actor THEN
    RAISE EXCEPTION 'A different authorized person must accept the requested handover';
  END IF;
  IF v_handover.accepted_at IS NOT NULL THEN
    IF p_accept AND v_handover.accepted_by = v_actor AND v_record.status = 'HANDED_OVER' THEN RETURN true; END IF;
    RAISE EXCEPTION 'The handover is already decided';
  END IF;
  IF v_record.status IS DISTINCT FROM 'IN_REVIEW' THEN RAISE EXCEPTION 'The stage is no longer in review'; END IF;
  IF NOT p_accept THEN
    INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
    VALUES (v_actor, 'projects', 'project_process_stage', p_record, 'handover_returned',
      'Returned the gated stage handover for rework.',
      jsonb_build_object('request', to_jsonb(v_handover), 'decision_note', btrim(p_note)));
    DELETE FROM public.project_stage_handover_requests WHERE stage_record_id = p_record;
    UPDATE public.project_process_stage_records SET status = 'IN_PROGRESS' WHERE id = p_record;
    PERFORM public.sync_lifecycle_task_status(v_record, 'IN_PROGRESS');
    RETURN true;
  END IF;
  PERFORM 1 FROM public.drive_nodes node
  WHERE node.id = v_handover.evidence_node_id AND node.project_id = p_project
    AND node.node_type = 'FILE' AND NOT node.is_trashed AND node.storage_path IS NOT NULL
    AND node.current_version = v_handover.evidence_version
    AND public.can_access_department_drive(v_actor, node.department_id, p_project)
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The handed-over evidence revision is no longer available'; END IF;

  UPDATE public.project_stage_handover_requests SET accepted_by = v_actor, accepted_at = v_now
  WHERE stage_record_id = p_record;
  UPDATE public.project_process_stage_records SET status = 'HANDED_OVER',
    evidence_drive_node_id = v_handover.evidence_node_id, completed_at = v_now WHERE id = p_record;
  PERFORM public.sync_lifecycle_task_status(v_record, 'HANDED_OVER');
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'projects', 'project_process_stage', p_record, 'handover_accepted',
    'Accepted the gated stage handover.',
    jsonb_build_object('project_id', p_project, 'evidence_node_id', v_handover.evidence_node_id,
      'evidence_version', v_handover.evidence_version, 'acceptance_note', btrim(p_note)));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.list_project_stage_handover_actions(uuid),
  public.accept_project_stage_handover(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_project_stage_handover_actions(uuid),
  public.accept_project_stage_handover(uuid, uuid, text, boolean) TO authenticated;
CREATE FUNCTION public.project_stage_assignment_candidates(p_project uuid, p_record uuid)
RETURNS TABLE(employee_id uuid, employee_name text, may_own boolean, may_review boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT employee.id, employee.display_name,
    CASE WHEN config.owning_department_id IS NULL THEN true ELSE EXISTS (
      SELECT 1 FROM public.employee_departments membership
      WHERE membership.employee_id = employee.id AND membership.department_id = config.owning_department_id
    ) END,
    CASE WHEN config.reviewer_department_id IS NULL THEN true ELSE EXISTS (
      SELECT 1 FROM public.employee_departments membership
      WHERE membership.employee_id = employee.id AND membership.department_id = config.reviewer_department_id
    ) END
  FROM public.project_process_stage_records record
  JOIN public.projects project ON project.id = record.project_id
  JOIN public.company_process_stages config ON config.id = record.company_process_stage_id
  JOIN public.project_team_members member ON member.project_id = project.id
  JOIN public.employees employee ON employee.id = member.employee_id
  WHERE project.id = p_project AND record.id = p_record AND project.status = 'active'
    AND record.status IN ('NOT_STARTED','IN_PROGRESS','BLOCKED','REDESIGN_REQUIRED')
    AND employee.employment_status = 'ACTIVE' AND employee.user_id IS NOT NULL
    AND auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'projects.manage')
    AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
  ORDER BY employee.display_name, employee.id
$$;

CREATE FUNCTION public.assign_project_stage_people(
  p_project uuid, p_record uuid, p_owner uuid, p_reviewer uuid, p_expected_updated_at timestamptz
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_project public.projects%ROWTYPE;
  v_stage public.project_process_stage_records%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'projects.manage'), false)
    OR p_owner IS NULL OR p_reviewer IS NULL OR p_owner = p_reviewer OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'Assign distinct active owner and reviewer';
  END IF;
  SELECT * INTO v_project FROM public.projects WHERE id = p_project FOR UPDATE;
  IF NOT FOUND OR v_project.status IS DISTINCT FROM 'active'
    OR NOT COALESCE(public.can_access_department_drive(v_actor, v_project.department_id, v_project.id), false) THEN
    RAISE EXCEPTION 'An accessible active project is required';
  END IF;
  SELECT * INTO v_stage FROM public.project_process_stage_records WHERE id = p_record AND project_id = p_project FOR UPDATE;
  IF NOT FOUND OR v_stage.status NOT IN ('NOT_STARTED','IN_PROGRESS','BLOCKED','REDESIGN_REQUIRED')
    OR v_stage.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Reload the editable project stage before assigning people';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_stage_assignment_candidates(p_project, p_record) WHERE employee_id = p_owner AND may_own)
    OR NOT EXISTS (SELECT 1 FROM public.project_stage_assignment_candidates(p_project, p_record) WHERE employee_id = p_reviewer AND may_review) THEN
    RAISE EXCEPTION 'Select eligible project team members for the assigned stage departments';
  END IF;
  IF v_stage.owner_employee_id = p_owner AND v_stage.reviewer_employee_id = p_reviewer THEN RETURN true; END IF;
  UPDATE public.project_process_stage_records
  SET owner_employee_id = p_owner, reviewer_employee_id = p_reviewer WHERE id = p_record;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'projects', 'project_process_stage', p_record, 'people_assigned',
    'Assigned project stage owner and reviewer.', jsonb_build_object('project_id', p_project,
      'owner_employee_id', p_owner, 'reviewer_employee_id', p_reviewer));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.project_stage_assignment_candidates(uuid, uuid),
  public.assign_project_stage_people(uuid, uuid, uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_stage_assignment_candidates(uuid, uuid),
  public.assign_project_stage_people(uuid, uuid, uuid, uuid, timestamptz) TO authenticated;
CREATE FUNCTION public.list_my_project_lifecycle_work()
RETURNS TABLE(project_id uuid, project_name text, stage_record_id uuid, stage_code text,
  stage_title text, stage_status text, action text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH eligible AS (
    SELECT project.id AS project_id, project.name AS project_name, record.id AS stage_record_id,
      config.stage_code, config.title AS stage_title, record.status AS stage_status,
      owner.user_id = auth.uid() AND record.status IN ('NOT_STARTED','IN_PROGRESS','BLOCKED','REDESIGN_REQUIRED') AS my_work,
      reviewer.user_id = auth.uid() AND record.status = 'IN_REVIEW' AND handover.stage_record_id IS NULL AS my_review,
      handover.stage_record_id IS NOT NULL AND handover.requested_by <> auth.uid()
        AND COALESCE(public.has_permission(auth.uid(), 'projects.manage'), false) AS my_handover
    FROM public.project_process_stage_records record
    JOIN public.projects project ON project.id = record.project_id AND project.status = 'active'
    JOIN public.company_process_stages config ON config.id = record.company_process_stage_id
    LEFT JOIN public.employees owner ON owner.id = record.owner_employee_id AND owner.employment_status = 'ACTIVE'
    LEFT JOIN public.employees reviewer ON reviewer.id = record.reviewer_employee_id AND reviewer.employment_status = 'ACTIVE'
    LEFT JOIN public.project_stage_handover_requests handover
      ON handover.stage_record_id = record.id AND handover.project_id = project.id
      AND handover.accepted_at IS NULL AND record.status = 'IN_REVIEW'
    WHERE auth.uid() IS NOT NULL AND public.can_access_department_drive(auth.uid(), project.department_id, project.id)
  )
  SELECT eligible.project_id, eligible.project_name, eligible.stage_record_id, eligible.stage_code,
    eligible.stage_title, eligible.stage_status,
    CASE WHEN my_handover THEN 'ACCEPT_HANDOVER' WHEN my_review THEN 'REVIEW' ELSE 'OWNER_WORK' END
  FROM eligible WHERE my_work OR my_review OR my_handover
  ORDER BY CASE WHEN my_handover THEN 0 WHEN my_review THEN 1 ELSE 2 END,
    eligible.project_name, eligible.stage_code, eligible.stage_record_id
$$;
REVOKE ALL ON FUNCTION public.list_my_project_lifecycle_work() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_project_lifecycle_work() TO authenticated;
COMMIT;
