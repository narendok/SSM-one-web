\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir expense_manager_route_acceptance.sql
ALTER TABLE public.quick_expenses ADD COLUMN expense_number text NOT NULL DEFAULT 'EXP-FIXTURE', ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN status text NOT NULL DEFAULT 'SUBMITTED',
  ADD COLUMN finance_notes text, ADD COLUMN finance_reviewed_at timestamptz, ADD COLUMN finance_reviewed_by uuid;
UPDATE public.employees SET reporting_manager_user_id = '00000000-0000-4000-8000-000000000095'
WHERE user_id = '00000000-0000-4000-8000-000000000062';
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_expense_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT permission = 'finance.edit' AND actor IN ('00000000-0000-4000-8000-000000000050',
    '00000000-0000-4000-8000-000000000095', '00000000-0000-4000-8000-000000000062')
$$;
\ir ../20261030_expense_review_decisions.sql
CREATE FUNCTION pg_temp.review_expense(stage text) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.record_expense_review('00000000-0000-4000-8000-000000000090', stage, 'APPROVED', 'Verified expense')
$$;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  PERFORM pg_temp.review_expense('FINANCE');
  RAISE EXCEPTION 'Requester self approval succeeded' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Expense review is unavailable' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM pg_temp.review_expense('FINANCE');
  RAISE EXCEPTION 'Finance skipped the reporting manager' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An independent Finance review requires prior manager approval' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000095';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.list_my_expense_reviews(0) WHERE next_stage = 'MANAGER')
  THEN RAISE EXCEPTION 'Assigned review was not discoverable'; END IF;
END;
$$;
SELECT pg_temp.review_expense('MANAGER');
DO $$
BEGIN
  PERFORM pg_temp.review_expense('FINANCE');
  RAISE EXCEPTION 'Manager approved both stages' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An independent Finance review requires prior manager approval' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.list_my_expense_reviews(0) WHERE next_stage = 'FINANCE')
  THEN RAISE EXCEPTION 'Assigned review was not discoverable'; END IF;
END;
$$;
SELECT pg_temp.review_expense('FINANCE');
SELECT pg_temp.review_expense('FINANCE');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.expense_review_decisions) <> 2
    OR (SELECT count(*) FROM public.activity_log WHERE action = 'expense_review_decided') <> 2
    OR NOT EXISTS (SELECT 1 FROM public.quick_expenses WHERE status = 'APPROVED'
      AND finance_reviewed_at IS NOT NULL AND finance_notes = 'Verified expense')
  THEN RAISE EXCEPTION 'Staged expense review did not persist exactly once'; END IF;
END;
$$;
SELECT 'Staged expense review passed' AS result;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_expense_review('00000000-0000-4000-8000-000000000090')
    WHERE manager_decision = 'APPROVED' AND finance_decision = 'APPROVED' AND next_stage IS NULL)
  THEN RAISE EXCEPTION 'Requester cannot see completed decisions or is incorrectly actionable'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000051';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.get_expense_review('00000000-0000-4000-8000-000000000090'))
  THEN RAISE EXCEPTION 'Unrelated user can see expense review information'; END IF;
END;
$$;
RESET ROLE;
SELECT 'Expense review visibility passed' AS result;
