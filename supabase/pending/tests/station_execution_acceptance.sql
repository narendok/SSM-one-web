\set ON_ERROR_STOP on
\ir hr_station_practicals_acceptance.sql
CREATE TABLE public.work_orders(id uuid PRIMARY KEY,route_id uuid);
CREATE TABLE public.production_units(id uuid PRIMARY KEY,work_order_id uuid,current_step_id uuid);
CREATE TABLE public.production_route_steps(id uuid PRIMARY KEY,route_id uuid,is_active boolean,step_number int);
CREATE TABLE public.production_step_executions(production_unit_id uuid,work_order_id uuid,route_step_id uuid,performed_by uuid);
CREATE OR REPLACE FUNCTION public.has_permission(p_actor uuid,p_permission text) RETURNS boolean LANGUAGE sql AS $$
 SELECT p_actor='00000000-0000-4000-8000-000000000062' AND p_permission='production.edit'
$$;
\ir ../20261108_station_execution.sql
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000062';
DO $$
DECLARE
  wo uuid:=gen_random_uuid(); unit uuid:=gen_random_uuid(); route uuid:=gen_random_uuid();
  step uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); actor uuid:=auth.uid();
  trainee uuid:='00000000-0000-4000-8000-000000000061';
  station uuid:='00000000-0000-4000-8000-000000000001';
  t timestamptz:=statement_timestamp();
BEGIN
  INSERT INTO public.work_orders VALUES(wo,route);
  INSERT INTO public.production_units VALUES(unit,wo,NULL);
  INSERT INTO public.production_route_steps VALUES(step,route,true,1),(other,route,true,2);
  INSERT INTO public.production_step_executions VALUES(unit,wo,step,actor);
  DELETE FROM public.production_step_executions;
  INSERT INTO public.production_station_steps VALUES(step,station);
  BEGIN
    INSERT INTO public.production_step_executions VALUES(unit,wo,other,actor);
    RAISE EXCEPTION 'Step bypass' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Current active route step required' THEN RAISE; END IF; END;
  INSERT INTO public.production_shift_esd(employee_id,station_id,shift_start,checked_at,shift_end,evidence_ref)
    VALUES(trainee,station,t-interval '2 hours',t-interval '1 hour',t,'expired');
  BEGIN
    INSERT INTO public.production_step_executions VALUES(unit,wo,step,actor);
    RAISE EXCEPTION 'Expired shift accepted' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'ALERT_HR_01%' THEN RAISE; END IF; END;
  INSERT INTO public.production_shift_esd(employee_id,station_id,shift_start,checked_at,shift_end,evidence_ref)
    VALUES(trainee,station,t-interval '1 hour',t,t+interval '1 hour','active');
  BEGIN
    INSERT INTO public.production_step_executions VALUES(unit,wo,step,gen_random_uuid());
    RAISE EXCEPTION 'Wrong actor accepted' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Authorized production operator required' THEN RAISE; END IF; END;
  INSERT INTO public.production_step_executions VALUES(unit,wo,step,actor);
  IF NOT EXISTS (SELECT FROM public.production_step_executions x JOIN public.production_shift_esd c ON c.id=x.shift_esd_id
    WHERE c.evidence_ref='active' AND x.practical_id IS NOT NULL) THEN RAISE EXCEPTION 'Missing evidence'; END IF;
  DELETE FROM public.production_station_steps;
  BEGIN
    UPDATE public.production_step_executions SET performed_by=actor;
    RAISE EXCEPTION 'Evidence removed' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Station mapping required for existing execution' THEN RAISE; END IF; END;
  INSERT INTO public.production_station_steps VALUES(step,station);
  UPDATE public.production_shift_esd SET revoked_at=t WHERE evidence_ref='active';
  BEGIN
    UPDATE public.production_step_executions SET performed_by=actor;
    RAISE EXCEPTION 'Revoked shift accepted' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'ALERT_HR_01%' THEN RAISE; END IF; END;
END;
$$;
SELECT 'Station execution passed' AS result;
