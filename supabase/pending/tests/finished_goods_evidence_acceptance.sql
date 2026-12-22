\set ON_ERROR_STOP on
\ir production_eol_approval_acceptance.sql
ALTER TABLE public.production_units ADD COLUMN unit_status text DEFAULT 'PACKED';
CREATE TABLE public.work_orders(id uuid PRIMARY KEY,route_snapshot jsonb);
ALTER TABLE public.production_units ADD COLUMN work_order_id uuid;
CREATE TABLE public.production_finished_goods_releases(production_unit_id uuid PRIMARY KEY,status text);
CREATE TABLE public.production_dispatch_units(production_unit_id uuid,dispatch_id uuid DEFAULT gen_random_uuid());
\ir ../20261109_finished_goods_evidence.sql
\ir ../20261110_dispatch_eol_checks.sql
CREATE FUNCTION pg_temp.check_candidate(u uuid, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT decision FROM public.dispatch_eol_checks(ARRAY[u])) IS DISTINCT FROM expected
    THEN RAISE EXCEPTION 'Expected dispatch decision %',expected; END IF;
END;
$$;
DO $$
DECLARE
  u uuid:='00000000-0000-4000-8000-000000000091';
  retest uuid:=gen_random_uuid();
BEGIN
  INSERT INTO public.production_finished_goods_releases VALUES(u,'RELEASED');
  PERFORM pg_temp.check_candidate(u,'READY');
  INSERT INTO public.production_dispatch_units VALUES(u);
  INSERT INTO public.production_unit_tests(id,production_unit_id,test_type,result,tested_at,tested_by)
    VALUES(retest,u,' eol ','FAIL','2025-02-04',gen_random_uuid());
  PERFORM pg_temp.check_candidate(u,'CHECK_EOL');
  BEGIN
    INSERT INTO public.production_dispatch_units VALUES(u);
    RAISE EXCEPTION 'Failed retest bypassed' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Latest EOL%' THEN RAISE; END IF; END;
  UPDATE public.production_unit_tests SET result='PASS',approved_at=now(),approved_by=gen_random_uuid() WHERE id=retest;
  BEGIN
    INSERT INTO public.production_dispatch_units VALUES(u);
    RAISE EXCEPTION 'Stale release accepted' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Review release%' THEN RAISE; END IF; END;
  PERFORM pg_temp.check_candidate(u,'REVIEW_RELEASE');
  UPDATE public.production_finished_goods_releases SET status='RELEASED';
  INSERT INTO public.production_dispatch_units VALUES(u);
  UPDATE public.production_units SET unit_status='HOLD';
  BEGIN
    UPDATE public.production_finished_goods_releases SET status='RELEASED';
    RAISE EXCEPTION 'Hold bypassed' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Unit is not eligible%' THEN RAISE; END IF; END;
  UPDATE public.production_finished_goods_releases SET status='BLOCKED';
END;
$$;
SELECT 'Finished goods evidence passed' AS result;

DO $$
DECLARE
  wo uuid:=gen_random_uuid(); serial uuid:=gen_random_uuid();
BEGIN
  IF public.snapshot_has_eol('[{"station_type":"EOL","is_active":false}]')
    OR public.snapshot_has_eol('{"steps":{}}') OR public.snapshot_has_eol('[{"station_type":"PRE-EOL"}]')
    OR NOT public.snapshot_has_eol('[{"station_type":" End-of-Line test "}]')
    THEN RAISE EXCEPTION 'Snapshot recognition mismatch'; END IF;
  INSERT INTO public.work_orders VALUES(wo,'{"steps":[{"station_type":"eol_02"}]}');
  INSERT INTO public.production_units(id,work_order_id) VALUES(serial,wo);
  BEGIN
    INSERT INTO public.production_finished_goods_releases VALUES(serial,'RELEASED');
    RAISE EXCEPTION 'Missing test accepted' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Required EOL%' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.production_dispatch_units VALUES(serial);
    RAISE EXCEPTION 'Missing test dispatched' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Required EOL%' THEN RAISE; END IF; END;
  INSERT INTO public.production_finished_goods_releases VALUES(serial,'BLOCKED');
END;
$$;
SELECT 'Required EOL checks passed' AS result;
