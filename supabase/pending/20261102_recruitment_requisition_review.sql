BEGIN;
CREATE FUNCTION public.advance_recruitment_requisition(p_requisition uuid, p_action text, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_requisition public.hr_job_requisitions%ROWTYPE;
  v_status text;
BEGIN
  IF v_actor IS NULL OR p_action IS NULL OR p_action NOT IN ('submit', 'approve', 'return')
    OR NOT COALESCE(public.has_permission(v_actor, 'recruitment.manage'), false)
    OR COALESCE(char_length(btrim(p_note)), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Recruitment permission and a review note are required';
  END IF;
  SELECT * INTO v_requisition FROM public.hr_job_requisitions WHERE id = p_requisition FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Requisition is unavailable'; END IF;

  IF p_action = 'submit' THEN
    IF v_requisition.status <> 'draft'
      OR (v_actor IS DISTINCT FROM v_requisition.created_by AND v_actor IS DISTINCT FROM v_requisition.hiring_manager_user_id)
      OR v_requisition.department_id IS NULL THEN
      RAISE EXCEPTION 'The requisition owner must submit a draft with a department';
    END IF;
    v_status := 'pending_approval';
  ELSE
    IF v_requisition.status <> 'pending_approval'
      OR v_actor = v_requisition.created_by OR v_actor = v_requisition.hiring_manager_user_id THEN
      RAISE EXCEPTION 'An independent reviewer must decide a submitted requisition';
    END IF;
    v_status := CASE p_action WHEN 'approve' THEN 'approved' ELSE 'draft' END;
  END IF;

  UPDATE public.hr_job_requisitions SET status = v_status WHERE id = p_requisition;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'hr', 'job_requisition', p_requisition, 'requisition_' || p_action, 'Recorded requisition decision.',
    jsonb_build_object('from_status', v_requisition.status, 'to_status', v_status, 'note', btrim(p_note)));
  RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.advance_recruitment_requisition(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advance_recruitment_requisition(uuid, text, text) TO authenticated;
COMMIT;
