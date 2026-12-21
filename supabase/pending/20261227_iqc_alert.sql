-- Pending only. Confirm QA code, recipient mapping, inbox index and scheduler owner before activation.
-- Register via the approved scheduler as database owner every 15 minutes after TEST:
-- SELECT cron.schedule('ssm-iqc-overdue','*/15 * * * *','SELECT public.notify_overdue_iqc()');
BEGIN;
CREATE FUNCTION public.notify_overdue_iqc() RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE delivered integer;
BEGIN
  WITH leads AS (
    SELECT DISTINCT d.department_lead_user_id AS recipient
    FROM public.departments d
    JOIN public.employees e ON e.user_id=d.department_lead_user_id
    WHERE d.is_active AND d.code='QA' AND e.employment_status='ACTIVE'
      AND public.phase6_can_quality(e.user_id) AND public.has_permission(e.user_id,'quality.view')
  ), due AS (
    SELECT i.id, l.recipient, 'iqc-overdue:'||i.id::text AS event_key
    FROM public.incoming_inspections i CROSS JOIN leads l
    WHERE i.status IN ('PENDING','HOLD') AND i.created_at < statement_timestamp()-interval '48 hours'
      AND NOT EXISTS (SELECT FROM public.notifications n WHERE n.user_id=l.recipient
        AND n.event_key='iqc-overdue:'||i.id::text)
    ORDER BY i.created_at,i.id,l.recipient LIMIT 100
    FOR UPDATE OF i SKIP LOCKED
  )
  INSERT INTO public.notifications(user_id,category,title,body,target_url,target_entity_type,target_entity_id,event_key)
  SELECT recipient,'SYSTEM','Incoming quality review overdue',
    'An inspection has been pending or held for over 48 hours. Review the current lot disposition.',
    '/quality/incoming?inspection='||id::text,'incoming_inspection',id,event_key FROM due
  ON CONFLICT (user_id,event_key) WHERE event_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS delivered = ROW_COUNT;
  RETURN delivered;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_overdue_iqc() FROM PUBLIC, anon, authenticated;
COMMIT;
