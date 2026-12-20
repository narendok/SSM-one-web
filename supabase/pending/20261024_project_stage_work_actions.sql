-- Pending lifecycle action. Completion and gated handover use separate review controls.
BEGIN;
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
COMMIT;
