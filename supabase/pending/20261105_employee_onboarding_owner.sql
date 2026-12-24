BEGIN;
-- Run with the caller's permissions. Keep manually assigned steps and completion history intact.
CREATE FUNCTION public.sync_employee_onboarding_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'employees' THEN
    UPDATE public.hr_employee_onboarding_items i
    SET owner_user_id = NEW.user_id
    FROM public.hr_employee_onboardings o
    WHERE o.employee_id = NEW.id AND o.status = 'in_progress' AND i.onboarding_id = o.id
      AND i.owner_kind = 'employee' AND i.status IN ('pending','in_progress')
      AND (i.owner_user_id IS NULL OR i.owner_user_id = OLD.user_id);
  ELSIF NEW.owner_kind = 'employee' AND NEW.owner_user_id IS NULL THEN
    SELECT e.user_id INTO NEW.owner_user_id FROM public.employees e
    JOIN public.hr_employee_onboardings o ON o.employee_id = e.id
    WHERE o.id = NEW.onboarding_id AND o.status = 'in_progress';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_employee_onboarding_owner() FROM PUBLIC;
CREATE TRIGGER onboarding_owner_link AFTER UPDATE OF user_id ON public.employees
  FOR EACH ROW WHEN (NEW.user_id IS DISTINCT FROM OLD.user_id)
  EXECUTE FUNCTION public.sync_employee_onboarding_owner();
CREATE TRIGGER onboarding_owner_insert BEFORE INSERT ON public.hr_employee_onboarding_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_employee_onboarding_owner();
UPDATE public.hr_employee_onboarding_items i SET owner_user_id = e.user_id
FROM public.hr_employee_onboardings o JOIN public.employees e ON e.id = o.employee_id
WHERE o.status = 'in_progress' AND i.onboarding_id = o.id AND i.owner_kind = 'employee'
  AND i.status IN ('pending','in_progress') AND i.owner_user_id IS NULL AND e.user_id IS NOT NULL;
COMMIT;
