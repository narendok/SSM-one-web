\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir expense_review_decisions_acceptance.sql
ALTER TABLE public.quick_expenses ADD COLUMN amount numeric NOT NULL DEFAULT 175,
  ADD COLUMN currency text NOT NULL DEFAULT 'INR';
INSERT INTO public.quick_expenses (id, requester_id)
VALUES ('00000000-0000-4000-8000-000000000098', '00000000-0000-4000-8000-000000000062');
\ir ../20261031_expense_settlement.sql
CREATE FUNCTION pg_temp.settle(id uuid) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.record_expense_settlement(id, CURRENT_DATE, 'Fixture payment')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  PERFORM pg_temp.settle('00000000-0000-4000-8000-000000000090');
  RAISE EXCEPTION 'Requester settled own expense' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Expense settlement is unavailable' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.settle('00000000-0000-4000-8000-000000000098');
  RAISE EXCEPTION 'Unapproved expense settled' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'A recorded Finance approval must precede settlement' THEN RAISE; END IF;
END;
$$;
SELECT pg_temp.settle('00000000-0000-4000-8000-000000000090');
SELECT pg_temp.settle('00000000-0000-4000-8000-000000000090');
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.expense_settlements
    WHERE payment_reference = 'Fixture payment' AND amount = 175 AND currency = 'INR') <> 1
  THEN RAISE EXCEPTION 'Requester could not read the exact settlement'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000051';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.expense_settlements) THEN RAISE EXCEPTION 'Unrelated caller saw settlement'; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'expense_settlement_recorded') <> 1
  THEN RAISE EXCEPTION 'Settlement did not create exactly one audit event'; END IF;
END;
$$;
SELECT 'Expense settlement passed' AS result;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_expense_settlement('00000000-0000-4000-8000-000000000090')
    WHERE payment_reference = 'Fixture payment' AND NOT can_record)
  THEN RAISE EXCEPTION 'Requester did not see recorded payment readback without write authority'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.get_expense_settlement('00000000-0000-4000-8000-000000000098') WHERE can_record)
    OR EXISTS (SELECT 1 FROM public.get_expense_settlement('00000000-0000-4000-8000-000000000090') WHERE can_record)
  THEN RAISE EXCEPTION 'An unapproved or already settled expense was actionable'; END IF;
END;
$$;
RESET ROLE;
SELECT 'Expense settlement readback and capability passed' AS result;
