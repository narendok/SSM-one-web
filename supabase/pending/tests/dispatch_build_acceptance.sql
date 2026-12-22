\set ON_ERROR_STOP on
\ir finished_goods_evidence_acceptance.sql
\ir ../20261111_dispatch_build.sql
DO $$
DECLARE
  u uuid:=gen_random_uuid(); t uuid:=gen_random_uuid();
BEGIN
  IF EXISTS (SELECT FROM public.production_dispatch_units WHERE shipped_eol_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Invented historical evidence'; END IF;
  INSERT INTO public.production_units(id) VALUES(u);
  INSERT INTO public.production_unit_tests(id,production_unit_id,test_type,result,tested_at,tested_by,approved_at,approved_by,measured_data)
    VALUES(t,u,'EOL','PASS',now(),gen_random_uuid(),now(),gen_random_uuid(),'{"firmware_revision":"FW1","hardware_revision":"HW2"}');
  INSERT INTO public.production_finished_goods_releases(production_unit_id,status) VALUES(u,'RELEASED');
  INSERT INTO public.production_dispatch_units(production_unit_id,shipped_fw_revision) VALUES(u,'wrong');
  UPDATE public.production_unit_tests SET measured_data='{"firmware_revision":"later"}' WHERE id=t;
  IF NOT EXISTS (SELECT FROM public.production_dispatch_units WHERE production_unit_id=u
    AND shipped_eol_id=t AND shipped_fw_revision='FW1' AND shipped_hw_revision='HW2')
    THEN RAISE EXCEPTION 'Incorrect snapshot'; END IF;
  BEGIN
    UPDATE public.production_dispatch_units SET shipped_hw_revision='wrong' WHERE production_unit_id=u;
    RAISE EXCEPTION 'Unexpected modification' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Shipment identity%' THEN RAISE; END IF; END;
END;
$$;
SELECT 'Shipment revisions passed' AS result;
