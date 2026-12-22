-- Pending after 20261109_finished_goods_evidence. The trigger remains authoritative at write time.
BEGIN;
CREATE FUNCTION public.dispatch_eol_checks(p_units uuid[])
RETURNS TABLE(unit_id uuid, decision text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT u.id, CASE
    WHEN u.unit_status IS DISTINCT FROM 'PACKED' OR r.status IS DISTINCT FROM 'RELEASED' THEN 'REVIEW_RELEASE'
    WHEN t.id IS NULL AND public.unit_has_eol_station(u.id) IS TRUE THEN 'MISSING_EOL'
    WHEN t.id IS NOT NULL AND (t.result IS DISTINCT FROM 'PASS' OR t.tested_at IS NULL
      OR t.approved_at IS NULL OR t.approved_at<t.tested_at OR t.approved_at>clock_timestamp()
      OR t.tested_by IS NULL OR t.approved_by IS NULL OR t.tested_by=t.approved_by) THEN 'CHECK_EOL'
    WHEN r.reviewed_eol_id IS DISTINCT FROM t.id THEN 'REVIEW_RELEASE'
    ELSE 'READY' END
  FROM public.production_units u
  LEFT JOIN public.production_finished_goods_releases r ON r.production_unit_id=u.id
  LEFT JOIN LATERAL (
    SELECT * FROM public.production_unit_tests
    WHERE production_unit_id=u.id AND upper(btrim(test_type))='EOL'
    ORDER BY tested_at DESC,created_at DESC,id DESC LIMIT 1
  ) t ON true
  WHERE u.id=ANY(p_units) AND cardinality(p_units)<=100
    AND public.has_permission(auth.uid(),'production.approve')
$$;
REVOKE ALL ON FUNCTION public.dispatch_eol_checks(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_eol_checks(uuid[]) TO authenticated;
COMMIT;
