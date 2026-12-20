-- Install after the separately reviewed receipt SQL and isolated caller acceptance.
BEGIN;
-- Activate after scoped caller acceptance alongside the existing handover write.
-- REVIEW ONLY. New own-actor read access requires specific managed approval.
-- Execute after the exact reviewed default-closed reader installation.
DO $reader_access$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.read_sales_feasibility_handover_receipt(uuid,uuid,uuid,uuid,uuid)'::regprocedure
   AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=public, pg_temp']) THEN
  RAISE EXCEPTION 'Handover reader authority is incompatible';
 END IF;
 IF has_function_privilege('anon','public.read_sales_feasibility_handover_receipt(uuid,uuid,uuid,uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.read_sales_feasibility_handover_receipt(uuid,uuid,uuid,uuid,uuid)','EXECUTE')
 OR has_table_privilege('authenticated','public.sales_feasibility_handover_requests','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('anon','public.sales_feasibility_handover_requests','SELECT,INSERT,UPDATE,DELETE') THEN
  RAISE EXCEPTION 'Handover receipt access is not closed';
 END IF;
END;
$reader_access$;
GRANT EXECUTE ON FUNCTION public.read_sales_feasibility_handover_receipt(uuid,uuid,uuid,uuid,uuid) TO authenticated;
CREATE FUNCTION public.sales_feasibility_handover_available()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'sales.manage')
    AND has_function_privilege(current_user,
      'public.submit_sales_feasibility_handover(uuid,uuid,uuid,uuid,text,text,text,uuid[],uuid[],timestamptz,uuid)', 'EXECUTE')
    AND has_function_privilege(current_user,
      'public.read_sales_feasibility_handover_receipt(uuid,uuid,uuid,uuid,uuid)', 'EXECUTE')
$$;
REVOKE ALL ON FUNCTION public.sales_feasibility_handover_available() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sales_feasibility_handover_available() TO authenticated;
COMMIT;
