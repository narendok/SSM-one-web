BEGIN;
-- Record a repair retest without changing the unit's original production release.
CREATE FUNCTION public.record_return_eol_retest(p_return uuid, p_request uuid, p_result text, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_return public.customer_returns%ROWTYPE;
  v_unit public.production_units%ROWTYPE;
  v_existing public.production_unit_tests%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'production.edit'), false)
    OR p_request IS NULL OR p_result IS NULL OR p_result NOT IN ('PASS', 'FAIL', 'INCONCLUSIVE')
    OR COALESCE(char_length(btrim(p_note)), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Production edit permission, test result and evidence are required';
  END IF;
  SELECT * INTO v_return FROM public.customer_returns WHERE id = p_return FOR UPDATE;
  IF NOT FOUND OR v_return.production_unit_id IS NULL OR v_return.received_date IS NULL THEN
    RAISE EXCEPTION 'A received serialized return is required';
  END IF;
  SELECT * INTO v_unit FROM public.production_units WHERE id = v_return.production_unit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The returned production unit is unavailable'; END IF;
  SELECT * INTO v_existing FROM public.production_unit_tests WHERE id = p_request;
  IF FOUND THEN
    IF v_existing.production_unit_id = v_unit.id AND v_existing.tested_by = v_actor
      AND v_existing.result = p_result AND v_existing.notes = btrim(p_note)
      AND v_existing.measured_data->>'customer_return_id' = p_return::text THEN RETURN p_request; END IF;
    RAISE EXCEPTION 'The retest request already identifies a different result';
  END IF;
  IF v_return.status <> 'ANALYSIS' OR EXISTS (
    SELECT 1 FROM public.customer_return_shipments WHERE return_id = p_return
  ) THEN RAISE EXCEPTION 'The return must be in analysis and awaiting shipment'; END IF;
  INSERT INTO public.production_unit_tests
    (id, production_unit_id, work_order_id, test_type, result, tested_at, tested_by, notes, measured_data)
  VALUES (p_request, v_unit.id, v_unit.work_order_id, 'EOL', p_result, clock_timestamp(), v_actor,
    btrim(p_note), jsonb_build_object('customer_return_id', p_return));
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'production', 'production_unit_test', p_request, 'return_eol_test_recorded', 'Recorded returned unit EOL test.',
    jsonb_build_object('return_id', p_return, 'production_unit_id', v_unit.id, 'result', p_result));
  RETURN p_request;
END;
$$;
REVOKE ALL ON FUNCTION public.record_return_eol_retest(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_return_eol_retest(uuid, uuid, text, text) TO authenticated;
COMMIT;
