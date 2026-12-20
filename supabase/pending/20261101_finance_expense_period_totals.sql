BEGIN;
CREATE FUNCTION public.get_finance_expense_period_totals(p_from date, p_through date)
RETURNS TABLE(currency text, approved_count bigint, approved_amount numeric, settled_count bigint, settled_amount numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_permission(auth.uid(), 'finance.edit'), false) THEN
    RAISE EXCEPTION 'Finance permission is required';
  END IF;
  IF p_from IS NULL OR p_through IS NULL OR p_through < p_from THEN
    RAISE EXCEPTION 'A valid reporting period is required';
  END IF;
  RETURN QUERY
  WITH approvals AS (
    SELECT expense.currency, count(*) AS total_count, sum(expense.amount) AS total_amount
    FROM public.quick_expenses expense
    WHERE expense.status = 'APPROVED'
      AND expense.finance_reviewed_at >= p_from::timestamp AT TIME ZONE 'UTC'
      AND expense.finance_reviewed_at < (p_through + 1)::timestamp AT TIME ZONE 'UTC'
    GROUP BY expense.currency
  ), settlements AS (
    SELECT settlement.currency, count(*) AS total_count, sum(settlement.amount) AS total_amount
    FROM public.expense_settlements settlement
    WHERE settlement.settled_on BETWEEN p_from AND p_through
    GROUP BY settlement.currency
  )
  SELECT COALESCE(a.currency, s.currency), COALESCE(a.total_count, 0), COALESCE(a.total_amount, 0),
    COALESCE(s.total_count, 0), COALESCE(s.total_amount, 0)
  FROM approvals a FULL JOIN settlements s ON s.currency = a.currency
  ORDER BY 1;
END;
$$;
REVOKE ALL ON FUNCTION public.get_finance_expense_period_totals(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_finance_expense_period_totals(date, date) TO authenticated;
COMMIT;
