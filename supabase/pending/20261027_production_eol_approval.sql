-- QA approves recorded EOL evidence separately from the operator who ran the test.
BEGIN;
CREATE FUNCTION public.approve_production_eol_test(p_unit uuid, p_test uuid, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_test public.production_unit_tests%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'production.approve'), false)
    OR COALESCE(char_length(btrim(p_note)), 0) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Production approval permission and a review note are required';
  END IF;
  PERFORM 1 FROM public.production_units WHERE id = p_unit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The production unit is unavailable'; END IF;
  SELECT * INTO v_test FROM public.production_unit_tests
  WHERE production_unit_id = p_unit AND upper(btrim(test_type)) = 'EOL'
  ORDER BY tested_at DESC, created_at DESC, id DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR v_test.id IS DISTINCT FROM p_test OR v_test.result IS DISTINCT FROM 'PASS'
    OR v_test.tested_at > clock_timestamp() OR v_test.tested_by IS NULL OR v_test.tested_by = v_actor THEN
    RAISE EXCEPTION 'A different reviewer must approve the latest passing EOL test for this unit';
  END IF;
  IF v_test.approved_at IS NOT NULL OR v_test.approved_by IS NOT NULL THEN
    IF v_test.approved_at IS NOT NULL AND v_test.approved_by = v_actor THEN RETURN p_test; END IF;
    RAISE EXCEPTION 'This EOL test already has an approval record';
  END IF;
  UPDATE public.production_unit_tests SET approved_at = clock_timestamp(), approved_by = v_actor WHERE id = p_test;
  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'production', 'production_unit_test', p_test, 'eol_test_approved',
    'Approved recorded end-of-line test.',
    jsonb_build_object('production_unit_id', p_unit, 'tested_at', v_test.tested_at,
      'tested_by', v_test.tested_by, 'review_note', btrim(p_note)));
  RETURN p_test;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_production_eol_test(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_production_eol_test(uuid, uuid, text) TO authenticated;
COMMIT;
