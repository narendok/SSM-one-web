-- Pending. Verify Phase 7 RPC write order and grants before activation.
BEGIN;
ALTER TABLE public.production_finished_goods_releases
  ADD COLUMN reviewed_eol_id uuid REFERENCES public.production_unit_tests(id);
CREATE FUNCTION public.guard_finished_goods_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  latest public.production_unit_tests%ROWTYPE;
  state text;
  dispatched boolean := TG_TABLE_NAME='production_dispatch_units';
BEGIN
  IF NOT dispatched THEN
    IF NEW.status IS DISTINCT FROM 'RELEASED' THEN
      NEW.reviewed_eol_id := NULL;
      RETURN NEW;
    END IF;
  END IF;
  SELECT unit_status INTO state FROM public.production_units WHERE id=NEW.production_unit_id FOR UPDATE;
  IF state IS NULL OR state NOT IN ('PASSED','PACKED') OR (dispatched AND state<>'PACKED')
    THEN RAISE EXCEPTION 'Unit is not eligible for release or dispatch'; END IF;
  SELECT * INTO latest FROM public.production_unit_tests
    WHERE production_unit_id=NEW.production_unit_id AND upper(btrim(test_type))='EOL'
    ORDER BY tested_at DESC, created_at DESC, id DESC LIMIT 1 FOR SHARE;
  -- Units without EOL records retain existing route-specific checks.
  IF FOUND AND (latest.result IS DISTINCT FROM 'PASS' OR latest.tested_at IS NULL
    OR latest.approved_at IS NULL OR latest.approved_at<latest.tested_at OR latest.approved_at>clock_timestamp()
    OR latest.tested_by IS NULL OR latest.approved_by IS NULL OR latest.tested_by=latest.approved_by)
    THEN RAISE EXCEPTION 'Latest EOL test requires an independently approved pass'; END IF;
  IF dispatched THEN
    PERFORM 1 FROM public.production_finished_goods_releases
      WHERE production_unit_id=NEW.production_unit_id AND status='RELEASED'
        AND reviewed_eol_id IS NOT DISTINCT FROM latest.id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Review release against current test evidence before dispatch'; END IF;
  ELSE
    NEW.reviewed_eol_id := latest.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_finished_goods_evidence() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_fg_release BEFORE INSERT OR UPDATE ON public.production_finished_goods_releases
  FOR EACH ROW EXECUTE FUNCTION public.guard_finished_goods_evidence();
CREATE TRIGGER guard_fg_dispatch BEFORE INSERT OR UPDATE OF production_unit_id,dispatch_id ON public.production_dispatch_units
  FOR EACH ROW EXECUTE FUNCTION public.guard_finished_goods_evidence();
COMMIT;
