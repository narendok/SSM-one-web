-- Pending. Validate existing Phase 7 execute and test-row write policies before activation.
BEGIN;
CREATE FUNCTION public.record_eol_build(p_order uuid,p_unit uuid,p_result text,p_notes text,p_hw text,p_fw text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
  receipt uuid;
  evidence jsonb;
  hw text := nullif(btrim(p_hw),'');
  fw text := nullif(btrim(p_fw),'');
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_permission(auth.uid(),'production.edit'),false)
    OR p_result IS NULL OR p_result NOT IN ('PASS','FAIL','INCONCLUSIVE')
    OR (hw IS NULL AND fw IS NULL) OR length(hw)>120 OR length(fw)>120
  THEN RAISE EXCEPTION 'Production permission, result and revision evidence required'; END IF;
  SELECT public.record_phase7_unit_test(p_order,p_unit,'EOL',p_result,p_notes) INTO receipt;
  SELECT coalesce(measured_data,'{}'::jsonb) INTO evidence FROM public.production_unit_tests
    WHERE id=receipt AND production_unit_id=p_unit AND work_order_id=p_order
      AND tested_by=auth.uid() AND result=p_result AND test_type='EOL'
      AND approved_at IS NULL AND approved_by IS NULL FOR UPDATE;
  IF NOT FOUND OR jsonb_typeof(evidence)<>'object'
    OR (hw IS NOT NULL AND evidence ? 'hardware_revision' AND evidence->'hardware_revision' IS DISTINCT FROM to_jsonb(hw))
    OR (fw IS NOT NULL AND evidence ? 'firmware_revision' AND evidence->'firmware_revision' IS DISTINCT FROM to_jsonb(fw))
    THEN RAISE EXCEPTION 'Cannot confirm EOL build evidence'; END IF;
  evidence := evidence || jsonb_strip_nulls(jsonb_build_object('hardware_revision',hw,'firmware_revision',fw));
  UPDATE public.production_unit_tests SET measured_data=evidence WHERE id=receipt;
  IF NOT FOUND THEN RAISE EXCEPTION 'EOL evidence write unavailable'; END IF;
  RETURN receipt;
END;
$$;
REVOKE ALL ON FUNCTION public.record_eol_build(uuid,uuid,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_eol_build(uuid,uuid,text,text,text,text) TO authenticated;
COMMIT;
