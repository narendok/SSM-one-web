BEGIN;
CREATE FUNCTION public.publish_recruitment_posting(p_posting uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_posting public.hr_job_postings%ROWTYPE;
  v_requisition public.hr_job_requisitions%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'recruitment.manage'), false) THEN
    RAISE EXCEPTION 'Recruitment management permission is required';
  END IF;
  SELECT * INTO v_posting FROM public.hr_job_postings WHERE id = p_posting FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Career opening is unavailable'; END IF;
  IF v_posting.is_published THEN RETURN p_posting; END IF;

  SELECT * INTO v_requisition FROM public.hr_job_requisitions WHERE id = v_posting.requisition_id FOR SHARE;
  IF NOT FOUND OR v_requisition.status NOT IN ('approved','open') OR v_posting.department_id IS NULL
    OR v_requisition.department_id IS DISTINCT FROM v_posting.department_id THEN
    RAISE EXCEPTION 'An approved requisition for the same department is required';
  END IF;
  UPDATE public.hr_job_postings SET is_published = true, published_at = now() WHERE id = p_posting;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'hr', 'job_posting', p_posting, 'published', 'Published an approved career opening.',
    jsonb_build_object('requisition_id', v_requisition.id, 'department_id', v_posting.department_id));
  RETURN p_posting;
END;
$$;
REVOKE ALL ON FUNCTION public.publish_recruitment_posting(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_recruitment_posting(uuid) TO authenticated;
COMMIT;
