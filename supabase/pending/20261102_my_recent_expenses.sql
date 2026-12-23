BEGIN;
CREATE FUNCTION public.my_recent_expenses()
RETURNS TABLE(expense_id uuid, expense_number text, request_status text,
  manager_decision text, finance_decision text, settled_on date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  WITH recent AS MATERIALIZED (
    SELECT e.id, e.expense_number, e.status, e.created_at
    FROM public.quick_expenses e
    WHERE e.requester_id = auth.uid()
    ORDER BY e.created_at DESC, e.id DESC LIMIT 3
  )
  SELECT r.id, r.expense_number::text, r.status::text,
    v.manager_decision, v.finance_decision, s.settled_on
  FROM recent r
  LEFT JOIN LATERAL public.get_expense_review(r.id) v ON true
  LEFT JOIN public.expense_settlements s ON s.expense_id = r.id
  ORDER BY r.created_at DESC, r.id DESC
$$;
REVOKE ALL ON FUNCTION public.my_recent_expenses() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_recent_expenses() TO authenticated;
COMMIT;
