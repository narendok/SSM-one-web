BEGIN;
ALTER TABLE public.hr_employee_onboardings ADD COLUMN provisioning_reviews jsonb
  CHECK (jsonb_typeof(provisioning_reviews) = 'array' AND jsonb_array_length(provisioning_reviews) = 2);
CREATE FUNCTION public.finalize_employee_onboarding(p_onboarding uuid, p_action text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_review jsonb;
  v_count integer;
  v_restored boolean := false;
  v_actor uuid := auth.uid();
  v_onboarding public.hr_employee_onboardings%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.can_manage_onboarding(v_actor), false)
    OR p_action IS NULL OR p_action NOT IN ('welcome_kit_ready','complete','restore_checklist') THEN
    RAISE EXCEPTION 'Onboarding management permission is required';
  END IF;
  SELECT * INTO v_onboarding FROM public.hr_employee_onboardings WHERE id = p_onboarding FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding record is unavailable'; END IF;
  IF p_action = 'complete' AND v_onboarding.status = 'completed' THEN RETURN 'completed'; END IF;
  IF p_action = 'welcome_kit_ready' AND v_onboarding.welcome_kit_status IN ('prepared','issued','ready') THEN RETURN 'ready'; END IF;
  IF v_onboarding.status <> 'in_progress' THEN RAISE EXCEPTION 'Only an active onboarding can be updated'; END IF;

  IF p_action IN ('restore_checklist','complete') THEN
    PERFORM 1 FROM public.hr_employee_onboarding_items WHERE onboarding_id = p_onboarding FOR UPDATE;
    FOR v_review IN SELECT value FROM jsonb_array_elements(v_onboarding.provisioning_reviews) LOOP
      SELECT count(*) INTO v_count FROM public.hr_employee_onboarding_items
      WHERE onboarding_id = p_onboarding AND source_item_id IS NULL AND owner_kind = 'hr'
        AND is_required AND title = v_review->>'title';
      IF v_count > 1 THEN RAISE EXCEPTION 'Duplicate provisioning reviews require HR review'; END IF;
      IF v_count = 0 THEN
        IF p_action = 'complete' THEN RAISE EXCEPTION 'Restore missing provisioning reviews first'; END IF;
        INSERT INTO public.hr_employee_onboarding_items
          (onboarding_id,title,description,owner_kind,owner_user_id,due_date,is_required,sort_order)
        SELECT p_onboarding,v_review->>'title',v_review->>'description','hr',v_onboarding.created_by,
          COALESCE(e.date_of_joining,(v_onboarding.started_at AT TIME ZONE 'UTC')::date,
            (v_onboarding.created_at AT TIME ZONE 'UTC')::date),true,
          (SELECT COALESCE(max(sort_order),0)+1 FROM public.hr_employee_onboarding_items WHERE onboarding_id=p_onboarding)
        FROM public.employees e WHERE e.id=v_onboarding.employee_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Employee is unavailable'; END IF;
        v_restored := true;
      END IF;
    END LOOP;
    IF EXISTS (
      SELECT step.id FROM public.hr_onboarding_items step
      JOIN public.hr_employee_onboarding_items saved ON saved.source_item_id = step.id
      WHERE step.plan_id = v_onboarding.plan_id AND saved.onboarding_id = p_onboarding
      GROUP BY step.id HAVING count(*) > 1
    ) THEN RAISE EXCEPTION 'Duplicate checklist steps require HR review'; END IF;
  END IF;

  IF p_action = 'restore_checklist' THEN
    IF v_onboarding.plan_id IS NULL AND v_onboarding.provisioning_reviews IS NULL THEN RAISE EXCEPTION 'A saved onboarding plan is required'; END IF;


    INSERT INTO public.hr_employee_onboarding_items
      (onboarding_id, source_item_id, title, description, owner_kind, owner_user_id, due_date, is_required, sort_order)
    SELECT p_onboarding, step.id, step.title, step.description, step.owner_kind,
      CASE step.owner_kind WHEN 'hr' THEN v_onboarding.created_by
        WHEN 'manager' THEN employee.reporting_manager_user_id END,
      COALESCE(employee.date_of_joining, (v_onboarding.started_at AT TIME ZONE 'UTC')::date,
        (v_onboarding.created_at AT TIME ZONE 'UTC')::date) + step.due_offset_days,
      step.is_required, step.sort_order
    FROM public.hr_onboarding_items AS step
    JOIN public.employees AS employee ON employee.id = v_onboarding.employee_id
    WHERE step.plan_id = v_onboarding.plan_id AND NOT EXISTS (
      SELECT 1 FROM public.hr_employee_onboarding_items saved
      WHERE saved.onboarding_id = p_onboarding AND saved.source_item_id = step.id
    );
    IF NOT FOUND AND NOT v_restored AND v_onboarding.provisioning_reviews IS NOT NULL AND EXISTS (SELECT 1 FROM public.employees WHERE id = v_onboarding.employee_id) THEN RETURN 'checklist_restored'; END IF;
    IF NOT FOUND AND NOT v_restored AND EXISTS (
      SELECT 1 FROM public.hr_onboarding_items WHERE plan_id = v_onboarding.plan_id
    ) AND EXISTS (SELECT 1 FROM public.employees WHERE id = v_onboarding.employee_id)
    THEN RETURN 'checklist_restored'; END IF;
    IF NOT FOUND AND NOT v_restored THEN RAISE EXCEPTION 'No plan checklist steps are available'; END IF;
  ELSIF p_action = 'welcome_kit_ready' THEN
    IF v_onboarding.welcome_kit_status <> 'pending' THEN RAISE EXCEPTION 'A pending welcome kit is required'; END IF;
    UPDATE public.hr_employee_onboardings SET welcome_kit_status = 'prepared' WHERE id = p_onboarding;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.hr_onboarding_items step
      WHERE step.plan_id = v_onboarding.plan_id AND NOT EXISTS (
        SELECT 1 FROM public.hr_employee_onboarding_items saved
        WHERE saved.onboarding_id = p_onboarding AND saved.source_item_id = step.id
      )
    ) THEN RAISE EXCEPTION 'The plan checklist is missing'; END IF;
    IF v_onboarding.welcome_kit_status NOT IN ('not_required','prepared','issued','ready') OR EXISTS (
      SELECT 1 FROM public.hr_employee_onboarding_items
      WHERE onboarding_id = p_onboarding AND is_required AND status IS DISTINCT FROM 'completed'
    ) THEN RAISE EXCEPTION 'Finish required steps and the welcome kit before completing onboarding'; END IF;
    UPDATE public.hr_employee_onboardings SET status = 'completed', completed_at = now() WHERE id = p_onboarding;
  END IF;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'hr', 'employee_onboarding', p_onboarding, p_action, 'Recorded onboarding progress.',
    jsonb_build_object('employee_id', v_onboarding.employee_id));
  RETURN CASE p_action WHEN 'complete' THEN 'completed' WHEN 'restore_checklist' THEN 'checklist_restored' ELSE 'ready' END;
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_employee_onboarding(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_employee_onboarding(uuid, text) TO authenticated;
COMMIT;
