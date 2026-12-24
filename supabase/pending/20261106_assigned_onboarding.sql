-- Pending review. Confirm only the caller's assigned items, without exposing parent HR data.
BEGIN;
CREATE FUNCTION public.my_active_onboarding_steps(p_ids uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT i.id FROM public.hr_employee_onboarding_items i
  JOIN public.hr_employee_onboardings o ON o.id = i.onboarding_id
  WHERE i.owner_user_id = auth.uid() AND i.id = ANY(p_ids)
    AND o.status = 'in_progress' AND i.status IN ('pending','in_progress')
$$;
CREATE FUNCTION public.finish_my_onboarding_step(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE parent_id uuid; saved uuid;
BEGIN
  SELECT o.id INTO parent_id FROM public.hr_employee_onboardings o
    JOIN public.hr_employee_onboarding_items i ON i.onboarding_id = o.id
    WHERE i.id = p_id AND i.owner_user_id = auth.uid() AND o.status = 'in_progress'
    FOR UPDATE OF o;
  IF parent_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.hr_employee_onboarding_items
    SET status = 'completed', completed_at = now(), completed_by_user_id = auth.uid()
    WHERE id = p_id AND owner_user_id = auth.uid() AND onboarding_id = parent_id
      AND status IN ('pending','in_progress') RETURNING id INTO saved;
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.my_active_onboarding_steps(uuid[]), public.finish_my_onboarding_step(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_active_onboarding_steps(uuid[]), public.finish_my_onboarding_step(uuid) TO authenticated;
COMMIT;
