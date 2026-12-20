\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
ALTER TABLE public.employees ADD COLUMN display_name text, ADD COLUMN reporting_manager_user_id uuid;
GRANT SELECT ON public.employees TO authenticated;
CREATE TABLE public.quick_expenses (id uuid PRIMARY KEY, requester_id uuid NOT NULL);
GRANT SELECT ON public.quick_expenses TO authenticated;
INSERT INTO public.quick_expenses VALUES ('00000000-0000-4000-8000-000000000090', '00000000-0000-4000-8000-000000000062');
INSERT INTO public.employees (id, user_id, display_name, employment_status)
VALUES ('00000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000095','Fixture manager','ACTIVE');
UPDATE public.employees SET reporting_manager_user_id = '00000000-0000-4000-8000-000000000095'
WHERE user_id = '00000000-0000-4000-8000-000000000062';
\ir ../20261029_expense_manager_route.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_expense_manager_route('00000000-0000-4000-8000-000000000090')
    WHERE route_status = 'ASSIGNED' AND manager_name = 'Fixture manager')
  THEN RAISE EXCEPTION 'Assigned reporting manager was not shown'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.get_expense_manager_route('00000000-0000-4000-8000-000000000090'))
  THEN RAISE EXCEPTION 'Unrelated caller saw the reporting route'; END IF;
END;
$$;
RESET ROLE;
UPDATE public.employees SET reporting_manager_user_id = user_id
WHERE user_id = '00000000-0000-4000-8000-000000000062';
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.get_expense_manager_route('00000000-0000-4000-8000-000000000090')
    WHERE route_status = 'SELF_ASSIGNED') THEN RAISE EXCEPTION 'Self assignment was not identified'; END IF;
END;
$$;
RESET ROLE;
SELECT 'Expense manager route passed' AS result;
