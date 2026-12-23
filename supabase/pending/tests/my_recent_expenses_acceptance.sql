\set ON_ERROR_STOP on
-- Disposable PostgreSQL only
\ir expense_settlement_acceptance.sql
\ir ../20261102_my_recent_expenses.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.my_recent_expenses()
    WHERE expense_id = '00000000-0000-4000-8000-000000000090'
      AND manager_decision = 'APPROVED' AND finance_decision = 'APPROVED' AND settled_on IS NOT NULL)
    THEN RAISE EXCEPTION 'Missing requester settlement'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.my_recent_expenses() WHERE expense_id = '00000000-0000-4000-8000-000000000090')
    THEN RAISE EXCEPTION 'Finance actor saw another user in personal summary'; END IF;
END;
$$;
RESET ROLE;
INSERT INTO public.quick_expenses(id,requester_id,expense_number,created_at)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000062','TEST-'||i,now()+i*interval '1 day'
FROM generate_series(1,4) i;
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF ARRAY(SELECT expense_number FROM public.my_recent_expenses()) <> ARRAY['TEST-4','TEST-3','TEST-2']
    THEN RAISE EXCEPTION 'Incorrect recent expenses'; END IF;
END;
$$;
RESET ROLE;
