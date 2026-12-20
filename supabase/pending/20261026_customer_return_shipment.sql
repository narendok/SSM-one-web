-- Return shipment is separate from the service case's closure.
BEGIN;
CREATE TABLE public.customer_return_shipments (
  return_id uuid PRIMARY KEY REFERENCES public.customer_returns(id),
  production_unit_id uuid NOT NULL REFERENCES public.production_units(id),
  eol_test_id uuid NOT NULL UNIQUE REFERENCES public.production_unit_tests(id),
  repair_completed_at timestamptz NOT NULL,
  tracking_reference text NOT NULL CHECK (char_length(btrim(tracking_reference)) BETWEEN 1 AND 200),
  shipped_at timestamptz NOT NULL DEFAULT now(),
  shipped_by uuid NOT NULL
);
ALTER TABLE public.customer_return_shipments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_return_shipments FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.customer_return_shipments TO authenticated;
CREATE POLICY customer_return_shipments_service_read ON public.customer_return_shipments
FOR SELECT TO authenticated USING (
  public.has_permission(auth.uid(), 'customer_service.view')
  AND EXISTS (SELECT 1 FROM public.customer_returns r WHERE r.id = return_id)
);

CREATE FUNCTION public.record_customer_return_shipment(
  p_return uuid, p_eol_test uuid, p_repair_completed_at timestamptz, p_tracking text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_return public.customer_returns%ROWTYPE;
  v_test public.production_unit_tests%ROWTYPE;
  v_prior public.customer_return_shipments%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'customer_service.edit'), false)
    OR NOT COALESCE(public.has_permission(v_actor, 'production.approve'), false) THEN
    RAISE EXCEPTION 'Service and Production approval permissions are required';
  END IF;
  SELECT * INTO v_return FROM public.customer_returns WHERE id = p_return FOR UPDATE;
  IF NOT FOUND OR v_return.status NOT IN ('ANALYSIS', 'CLOSED')
    OR v_return.production_unit_id IS NULL OR v_return.received_date IS NULL
    OR p_repair_completed_at IS NULL OR p_repair_completed_at < (v_return.received_date::timestamp AT TIME ZONE 'UTC')
    OR p_repair_completed_at > now() OR COALESCE(char_length(btrim(p_tracking)), 0) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'A serialized return, repair completion time and tracking reference are required';
  END IF;

  SELECT * INTO v_prior FROM public.customer_return_shipments WHERE return_id = p_return;
  IF FOUND THEN
    IF v_prior.eol_test_id = p_eol_test AND v_prior.repair_completed_at = p_repair_completed_at
      AND v_prior.tracking_reference = btrim(p_tracking) THEN RETURN p_return; END IF;
    RAISE EXCEPTION 'A shipment is already recorded for this return';
  END IF;

  SELECT * INTO v_test FROM public.production_unit_tests
  WHERE production_unit_id = v_return.production_unit_id AND upper(btrim(test_type)) = 'EOL'
    AND tested_at >= p_repair_completed_at
  ORDER BY tested_at DESC, created_at DESC, id DESC LIMIT 1 FOR SHARE;
  IF NOT FOUND OR v_test.id IS DISTINCT FROM p_eol_test OR v_test.result IS DISTINCT FROM 'PASS'
    OR v_test.measured_data->>'customer_return_id' IS DISTINCT FROM p_return::text
    OR v_test.approved_by IS NULL OR v_test.approved_at IS NULL
    OR v_test.approved_at < v_test.tested_at OR v_test.approved_at > now() THEN
    RAISE EXCEPTION 'The latest same-unit EOL test after repair must be passed, approved and linked to this return';
  END IF;

  INSERT INTO public.customer_return_shipments (return_id, production_unit_id, eol_test_id,
    repair_completed_at, tracking_reference, shipped_by)
  VALUES (p_return, v_return.production_unit_id, v_test.id, p_repair_completed_at, btrim(p_tracking), v_actor);
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'customer_service', 'customer_return', p_return, 'return_shipment_recorded', 'Recorded repaired unit shipment.',
    jsonb_build_object('production_unit_id', v_return.production_unit_id, 'eol_test_id', v_test.id,
      'eol_tested_at', v_test.tested_at, 'eol_approved_at', v_test.approved_at, 'eol_approved_by', v_test.approved_by,
      'repair_completed_at', p_repair_completed_at, 'tracking_reference', btrim(p_tracking)));
  RETURN p_return;
END;
$$;
REVOKE ALL ON FUNCTION public.record_customer_return_shipment(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_customer_return_shipment(uuid, uuid, timestamptz, text) TO authenticated;
COMMIT;
