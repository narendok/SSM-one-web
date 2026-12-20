-- Apply after the customer service register migration.
BEGIN;
CREATE FUNCTION public.audit_customer_warranty_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor, 'customer_service.edit'), false) THEN
    RAISE EXCEPTION 'Warranty review permission is required';
  END IF;
  IF OLD.status <> 'OPEN' OR NEW.status <> 'OPEN'
    OR OLD.eligibility_status <> 'REVIEW_REQUIRED'
    OR NEW.eligibility_status NOT IN ('IN_WARRANTY', 'OUT_OF_WARRANTY')
    OR COALESCE(char_length(btrim(NEW.eligibility_notes)), 0) NOT BETWEEN 1 AND 2000
    OR NEW.complaint_id IS DISTINCT FROM OLD.complaint_id
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.production_unit_id IS DISTINCT FROM OLD.production_unit_id THEN
    RAISE EXCEPTION 'An open warranty claim and decision evidence are required';
  END IF;

  INSERT INTO public.activity_log (actor_user_id, module_key, entity_type, entity_id, action, summary, after_data)
  VALUES (v_actor, 'customer_service', 'customer_warranty_claim', NEW.id, 'warranty_eligibility_decided',
    'Recorded warranty eligibility decision.',
    jsonb_build_object('eligibility_status', NEW.eligibility_status, 'decision_note', btrim(NEW.eligibility_notes),
      'complaint_id', NEW.complaint_id, 'customer_id', NEW.customer_id, 'production_unit_id', NEW.production_unit_id));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_customer_warranty_decision() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_customer_warranty_decision
AFTER UPDATE OF eligibility_status ON public.customer_warranty_claims
FOR EACH ROW WHEN (OLD.eligibility_status IS DISTINCT FROM NEW.eligibility_status)
EXECUTE FUNCTION public.audit_customer_warranty_decision();
COMMIT;
