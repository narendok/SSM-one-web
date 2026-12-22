\set ON_ERROR_STOP on
\ir dispatch_build_acceptance.sql
ALTER TABLE public.production_unit_tests ADD COLUMN work_order_id uuid, ADD COLUMN notes text;
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_before_build;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
 SELECT public.fixture_before_build(actor,permission) OR
 (actor='00000000-0000-4000-8000-000000000062' AND permission='production.edit')
$$;
-- Isolated substitute for the existing managed test writer.
CREATE FUNCTION public.record_phase7_unit_test(uuid,uuid,text,text,text) RETURNS uuid LANGUAGE sql AS $$
 INSERT INTO public.production_unit_tests(id,work_order_id,production_unit_id,test_type,result,notes,tested_by,tested_at,measured_data)
 VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,auth.uid(),clock_timestamp(),
   CASE WHEN $5='conflict' THEN '{"hardware_revision":"different"}'::jsonb ELSE '{"voltage":12}'::jsonb END)
 RETURNING id
$$;
\ir ../20261112_record_eol_build.sql
GRANT SELECT,INSERT,UPDATE ON public.production_unit_tests TO authenticated;
INSERT INTO public.production_units(id) VALUES('00000000-0000-4000-8000-000000000045');
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000062';
DO $$
DECLARE
  u uuid:='00000000-0000-4000-8000-000000000045';
BEGIN
  PERFORM public.record_eol_build(gen_random_uuid(),u,'PASS','ok',' H2 ','F3');
  BEGIN
    PERFORM public.record_eol_build(gen_random_uuid(),u,'FAIL','conflict','H4','F4');
    RAISE EXCEPTION 'Overwrote revision' USING ERRCODE='22023';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Cannot confirm EOL build evidence' THEN RAISE; END IF; END;
  IF (SELECT count(*) FROM public.production_unit_tests WHERE production_unit_id=u)<>1
    OR NOT EXISTS (SELECT FROM public.production_unit_tests WHERE production_unit_id=u
      AND measured_data='{"voltage":12,"hardware_revision":"H2","firmware_revision":"F3"}'::jsonb)
    THEN RAISE EXCEPTION 'Expected one preserved test'; END IF;
END;
$$;
RESET ROLE;
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000050';
DO $$
DECLARE
  u uuid:='00000000-0000-4000-8000-000000000045';
BEGIN
  PERFORM public.approve_production_eol_test(u,(SELECT id FROM public.production_unit_tests WHERE production_unit_id=u),'Checked');
  INSERT INTO public.production_finished_goods_releases(production_unit_id,status) VALUES(u,'RELEASED');
  INSERT INTO public.production_dispatch_units(production_unit_id) VALUES(u);
  IF NOT EXISTS (SELECT FROM public.production_dispatch_units WHERE production_unit_id=u AND shipped_hw_revision='H2'
    AND shipped_fw_revision='F3') THEN RAISE EXCEPTION 'Build missing at dispatch'; END IF;
END;
$$;
SELECT 'Build capture through dispatch passed' AS result;
