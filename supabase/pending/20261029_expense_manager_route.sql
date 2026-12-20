BEGIN;
CREATE FUNCTION public.get_expense_manager_route(p_expense uuid)
RETURNS TABLE(manager_name text, route_status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT manager.display_name,
    CASE
      WHEN requester.user_id IS NULL THEN 'REQUESTER_UNAVAILABLE'
      WHEN requester.reporting_manager_user_id IS NULL THEN 'NOT_ASSIGNED'
      WHEN requester.reporting_manager_user_id = requester.user_id THEN 'SELF_ASSIGNED'
      WHEN manager.user_id IS NULL THEN 'MANAGER_UNAVAILABLE'
      ELSE 'ASSIGNED'
    END
  FROM public.quick_expenses expense
  LEFT JOIN public.employees requester ON requester.user_id = expense.requester_id
    AND requester.employment_status = 'ACTIVE'
  LEFT JOIN public.employees manager ON manager.user_id = requester.reporting_manager_user_id
    AND manager.employment_status = 'ACTIVE'
  WHERE expense.id = p_expense AND expense.requester_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.get_expense_manager_route(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_expense_manager_route(uuid) TO authenticated;
COMMIT;
