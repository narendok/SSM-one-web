-- Pending review. Use the caller's existing HR and directory permissions.
BEGIN;
CREATE FUNCTION public.assign_onboarding_it_step(p_step uuid, p_previous uuid, p_owner uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE actor uuid := auth.uid(); saved uuid; parent uuid;
BEGIN
 IF actor IS NULL OR public.can_manage_onboarding(actor) IS NOT TRUE THEN
   RAISE EXCEPTION 'Onboarding management permission required';
 END IF;
 SELECT o.id INTO parent FROM public.hr_employee_onboardings o
 JOIN public.hr_employee_onboarding_items i ON i.onboarding_id=o.id
 WHERE i.id=p_step AND o.status='in_progress' FOR UPDATE OF o;
 IF parent IS NULL OR p_owner IS NOT DISTINCT FROM p_previous OR NOT EXISTS (
   SELECT FROM public.employees WHERE employment_status='ACTIVE' AND user_id=p_owner
 ) THEN RAISE EXCEPTION 'Check the active onboarding and owner'; END IF;
 UPDATE public.hr_employee_onboarding_items SET owner_user_id=p_owner
 WHERE id=p_step AND onboarding_id=parent AND owner_kind='it' AND status IN ('pending','in_progress')
 AND owner_user_id IS NOT DISTINCT FROM p_previous RETURNING id INTO saved;
 IF saved IS NULL THEN RAISE EXCEPTION 'Refresh the task before assigning'; END IF;
 INSERT INTO public.activity_log(actor_user_id,module_key,entity_type,entity_id,action,summary,after_data)
 VALUES(actor,'hr','employee_onboarding_item',saved,'owner_assigned','Assigned IT onboarding task',
 jsonb_build_object('previous_owner',p_previous,'owner',p_owner));
 RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.assign_onboarding_it_step(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_onboarding_it_step(uuid,uuid,uuid) TO authenticated;
COMMIT;
