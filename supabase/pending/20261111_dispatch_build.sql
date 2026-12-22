-- Pending after finished goods evidence. No reconstruction from mutable unit data.
BEGIN;
ALTER TABLE public.production_dispatch_units
  ADD COLUMN shipped_eol_id uuid REFERENCES public.production_unit_tests(id),
  ADD COLUMN shipped_fw_revision text,
  ADD COLUMN shipped_hw_revision text;
CREATE FUNCTION public.capture_shipped_revisions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  payload jsonb;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.production_unit_id,NEW.dispatch_id,NEW.shipped_eol_id,NEW.shipped_fw_revision,NEW.shipped_hw_revision)
      IS DISTINCT FROM (OLD.production_unit_id,OLD.dispatch_id,OLD.shipped_eol_id,OLD.shipped_fw_revision,OLD.shipped_hw_revision)
    THEN RAISE EXCEPTION 'Shipment identity and as-built evidence cannot be reassigned'; END IF;
    RETURN NEW;
  END IF;
  SELECT t.id,t.measured_data INTO NEW.shipped_eol_id,payload
  FROM public.production_finished_goods_releases r JOIN public.production_unit_tests t
    ON t.id=r.reviewed_eol_id AND t.production_unit_id=r.production_unit_id
  WHERE r.production_unit_id=NEW.production_unit_id AND r.status='RELEASED'
    AND upper(btrim(t.test_type))='EOL' AND t.result='PASS'
    AND t.approved_at IS NOT NULL AND t.approved_by<>t.tested_by;
  NEW.shipped_fw_revision := CASE WHEN jsonb_typeof(payload->'firmware_revision')='string'
    THEN nullif(btrim(payload->>'firmware_revision'),'') END;
  NEW.shipped_hw_revision := CASE WHEN jsonb_typeof(payload->'hardware_revision')='string'
    THEN nullif(btrim(payload->>'hardware_revision'),'') END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.capture_shipped_revisions() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER snapshot_shipped_build BEFORE INSERT OR UPDATE ON public.production_dispatch_units
  FOR EACH ROW EXECUTE FUNCTION public.capture_shipped_revisions();
COMMIT;
