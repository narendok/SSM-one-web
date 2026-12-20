\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir expense_settlement_acceptance.sql
\ir ../20261101_finance_expense_period_totals.sql
INSERT INTO public.quick_expenses (id, requester_id, status, amount, currency, finance_reviewed_at)
VALUES ('00000000-0000-4000-8000-000000000099', '00000000-0000-4000-8000-000000000062',
  'APPROVED', 40, 'USD', CURRENT_DATE::timestamp AT TIME ZONE 'UTC');
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_finance_expense_period_totals(CURRENT_DATE, CURRENT_DATE)
      WHERE currency = 'INR' AND approved_count = 1 AND approved_amount = 175
        AND settled_count = 1 AND settled_amount = 175)
    OR NOT EXISTS (SELECT 1 FROM public.get_finance_expense_period_totals(CURRENT_DATE, CURRENT_DATE)
      WHERE currency = 'USD' AND approved_count = 1 AND approved_amount = 40 AND settled_count = 0)
    OR EXISTS (SELECT 1 FROM public.get_finance_expense_period_totals(CURRENT_DATE - 1, CURRENT_DATE - 1))
  THEN RAISE EXCEPTION 'Period or currency totals were not isolated'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000051';
DO $$
BEGIN
  PERFORM public.get_finance_expense_period_totals(CURRENT_DATE, CURRENT_DATE);
  RAISE EXCEPTION 'Unrelated caller received Finance totals' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Finance permission is required' THEN RAISE; END IF;
END;
$$;
RESET ROLE;
SELECT 'Finance expense period totals passed' AS result;
