-- Apply before the revision-aware policy screen. Legacy evidence stays unversioned.
BEGIN;
ALTER TABLE public.hr_policy_acknowledgements ADD COLUMN policy_version text;
DO $$
DECLARE old_key name;
BEGIN
 SELECT conname INTO STRICT old_key FROM pg_constraint
 WHERE conrelid='public.hr_policy_acknowledgements'::regclass AND contype='u'
 AND pg_get_constraintdef(oid)='UNIQUE (policy_id, employee_id)';
 EXECUTE format('ALTER TABLE public.hr_policy_acknowledgements DROP CONSTRAINT %I',old_key);
END $$;
ALTER TABLE public.hr_policy_acknowledgements ADD CONSTRAINT receipt_per_revision
 UNIQUE(policy_id,employee_id,policy_version);
CREATE FUNCTION public.check_policy_receipt_version() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM public.hr_policies p WHERE p.id=NEW.policy_id
   AND p.version=NEW.policy_version AND p.is_active AND p.published_at<=now())
 THEN RAISE EXCEPTION 'Review the current published policy before acknowledging'; END IF;
 NEW.acknowledged_at := now();
 RETURN NEW;
END $$;
CREATE TRIGGER policy_receipt_version BEFORE INSERT ON public.hr_policy_acknowledgements
 FOR EACH ROW EXECUTE FUNCTION public.check_policy_receipt_version();
CREATE FUNCTION public.protect_published_policy() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.published_at IS NOT NULL AND
   (OLD.policy_code,OLD.version,OLD.title,OLD.summary,OLD.document_node_id,OLD.published_at)
   IS DISTINCT FROM
   (NEW.policy_code,NEW.version,NEW.title,NEW.summary,NEW.document_node_id,NEW.published_at)
 THEN RAISE EXCEPTION 'Publish a new policy revision instead'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER preserve_policy_revision BEFORE UPDATE ON public.hr_policies
 FOR EACH ROW EXECUTE FUNCTION public.protect_published_policy();
COMMIT;
