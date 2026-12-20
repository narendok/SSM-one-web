BEGIN;
ALTER TABLE public.quick_expenses
  ADD COLUMN reporting_manager_at_submission uuid,
  ADD COLUMN manager_route_captured boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.capture_expense_manager_route()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.reporting_manager_at_submission := (
    SELECT e.reporting_manager_user_id FROM public.employees e
    WHERE e.user_id = NEW.requester_id AND e.employment_status = 'ACTIVE'
  );
  NEW.manager_route_captured := true;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.capture_expense_manager_route() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER capture_expense_manager_route BEFORE INSERT ON public.quick_expenses
FOR EACH ROW EXECUTE FUNCTION public.capture_expense_manager_route();

CREATE FUNCTION public.protect_expense_manager_route()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.reporting_manager_at_submission IS DISTINCT FROM OLD.reporting_manager_at_submission
    OR NEW.manager_route_captured IS DISTINCT FROM OLD.manager_route_captured
    OR (OLD.manager_route_captured AND NEW.requester_id IS DISTINCT FROM OLD.requester_id) THEN
    RAISE EXCEPTION 'The submitted expense reporting route cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_expense_manager_route() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_expense_manager_route
BEFORE UPDATE OF reporting_manager_at_submission, manager_route_captured, requester_id ON public.quick_expenses
FOR EACH ROW EXECUTE FUNCTION public.protect_expense_manager_route();

CREATE FUNCTION public.get_expense_manager_route(p_expense uuid)
RETURNS TABLE(manager_name text, route_status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT manager.display_name,
    CASE
      WHEN requester.user_id IS NULL THEN 'REQUESTER_UNAVAILABLE'
      WHEN route.manager_id IS NULL THEN 'NOT_ASSIGNED'
      WHEN route.manager_id = requester.user_id THEN 'SELF_ASSIGNED'
      WHEN manager.user_id IS NULL THEN 'MANAGER_UNAVAILABLE'
      ELSE 'ASSIGNED'
    END
  FROM public.quick_expenses expense
  LEFT JOIN public.employees requester ON requester.user_id = expense.requester_id
    AND requester.employment_status = 'ACTIVE'
  CROSS JOIN LATERAL (SELECT CASE WHEN expense.manager_route_captured THEN expense.reporting_manager_at_submission
    ELSE requester.reporting_manager_user_id END AS manager_id) route
  LEFT JOIN public.employees manager ON manager.user_id = route.manager_id
    AND manager.employment_status = 'ACTIVE'
  WHERE expense.id = p_expense AND expense.requester_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.get_expense_manager_route(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expense_manager_route(uuid) TO authenticated;
COMMIT;
