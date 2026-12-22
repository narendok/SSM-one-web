-- Pending only. Populate controlled routes and trusted turnstile feed before enabling.
-- Never accept employee identity, shift windows or ESD clearance from the shop-floor form.
BEGIN;
CREATE TABLE public.production_station_steps (
  route_step_id uuid NOT NULL REFERENCES public.production_route_steps(id),
  station_id uuid NOT NULL REFERENCES public.hr_station_assessors(station_id),
  PRIMARY KEY(route_step_id,station_id)
);
CREATE TABLE public.production_shift_esd (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  station_id uuid NOT NULL REFERENCES public.hr_station_assessors(station_id),
  shift_start timestamptz NOT NULL,
  shift_end timestamptz NOT NULL,
  checked_at timestamptz NOT NULL,
  evidence_ref text NOT NULL UNIQUE CHECK (length(btrim(evidence_ref))>0),
  revoked_at timestamptz,
  CHECK (shift_start<=checked_at AND checked_at<shift_end)
);
ALTER TABLE public.production_station_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_shift_esd ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.production_station_steps, public.production_shift_esd FROM PUBLIC, anon, authenticated;
ALTER TABLE public.production_step_executions
  ADD COLUMN shift_esd_id uuid REFERENCES public.production_shift_esd(id),
  ADD COLUMN practical_id uuid REFERENCES public.hr_station_practicals(id);
CREATE FUNCTION public.check_station_execution() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  actor uuid := auth.uid();
  route uuid;
  current_step uuid;
  clearance uuid;
  practical uuid;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.production_unit_id,NEW.work_order_id,NEW.route_step_id)
      IS DISTINCT FROM (OLD.production_unit_id,OLD.work_order_id,OLD.route_step_id)
    THEN RAISE EXCEPTION 'Execution references cannot be reassigned'; END IF;
  IF TG_OP='UPDATE' AND OLD.shift_esd_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.production_station_steps WHERE route_step_id=OLD.route_step_id
  ) THEN RAISE EXCEPTION 'Station mapping required for existing execution'; END IF;
  NEW.shift_esd_id := NULL;
  NEW.practical_id := NULL;
  SELECT w.route_id,u.current_step_id INTO route,current_step FROM public.production_units u
    JOIN public.work_orders w ON w.id=u.work_order_id
    WHERE u.id=NEW.production_unit_id AND w.id=NEW.work_order_id FOR SHARE OF u,w;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid work order or unit'; END IF;
  IF NOT EXISTS (SELECT FROM public.production_route_steps r JOIN public.production_station_steps s
      ON s.route_step_id=r.id WHERE r.route_id=route) THEN
    IF EXISTS (SELECT FROM public.production_station_steps WHERE route_step_id=NEW.route_step_id)
      THEN RAISE EXCEPTION 'Station step does not match work order'; END IF;
    RETURN NEW;
  END IF;
  IF current_step IS NULL THEN
    SELECT id INTO current_step FROM public.production_route_steps
      WHERE route_id=route AND is_active ORDER BY step_number,id LIMIT 1;
  END IF;
  IF NEW.route_step_id IS DISTINCT FROM current_step OR NOT EXISTS (
    SELECT FROM public.production_route_steps WHERE id=current_step AND route_id=route AND is_active
  ) THEN RAISE EXCEPTION 'Current active route step required'; END IF;
  IF NOT EXISTS (SELECT FROM public.production_station_steps WHERE route_step_id=current_step)
    THEN RETURN NEW; END IF;
  IF actor IS NULL OR NEW.performed_by IS DISTINCT FROM actor
    OR NOT COALESCE(public.has_permission(actor,'production.edit'),false)
    THEN RAISE EXCEPTION 'Authorized production operator required'; END IF;
  BEGIN
    SELECT c.id,p.id INTO STRICT clearance,practical
    FROM public.production_station_steps s
    JOIN public.hr_station_assessors a ON a.station_id=s.station_id AND a.enabled
    JOIN public.departments d ON d.id=a.department_id AND d.is_active
    JOIN public.employees e ON e.user_id=actor AND e.employment_status='ACTIVE'
    JOIN public.production_shift_esd c ON c.station_id=s.station_id AND c.employee_id=e.id
    JOIN public.hr_station_practicals p ON p.employee_id=e.id AND p.station_id=s.station_id
      AND p.department_id=d.id AND p.qa_at IS NOT NULL AND p.qa_user_id IS NOT NULL
      AND p.qa_user_id<>p.l1_user_id AND p.qa_at<=statement_timestamp()
    WHERE s.route_step_id=current_step AND c.revoked_at IS NULL
      AND c.checked_at<=statement_timestamp() AND statement_timestamp()<c.shift_end
      AND EXISTS (SELECT FROM public.employee_departments m WHERE m.employee_id=e.id AND m.department_id=d.id)
    FOR SHARE OF c,p,a,e,d,s;
  EXCEPTION WHEN no_data_found OR too_many_rows THEN
    RAISE EXCEPTION 'ALERT_HR_01: Confirm one active station check-in and signed practical';
  END;
  IF TG_OP='UPDATE' AND OLD.shift_esd_id IS NOT NULL AND
    (OLD.shift_esd_id,OLD.practical_id) IS DISTINCT FROM (clearance,practical)
    THEN RAISE EXCEPTION 'Start a new execution for a different shift or assessment'; END IF;
  NEW.shift_esd_id := clearance;
  NEW.practical_id := practical;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_station_execution() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_station_execution BEFORE INSERT OR UPDATE ON public.production_step_executions
  FOR EACH ROW EXECUTE FUNCTION public.check_station_execution();
COMMIT;
