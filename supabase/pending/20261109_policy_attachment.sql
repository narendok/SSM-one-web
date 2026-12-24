-- Requires 20261108_policy_version. Never infer a legacy attachment revision.
BEGIN;
ALTER TABLE public.hr_policies ADD COLUMN document_version integer CHECK(document_version>0);
CREATE FUNCTION public.guard_policy_file() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE node uuid; revision integer;
BEGIN
 IF TG_TABLE_NAME='hr_policies' THEN
   IF TG_OP='UPDATE' AND OLD.published_at IS NOT NULL THEN
     IF OLD.document_version IS DISTINCT FROM NEW.document_version THEN RAISE EXCEPTION 'Publish a new policy revision'; END IF;
     RETURN NEW;
   END IF;
   node:=NEW.document_node_id; revision:=NEW.document_version;
 ELSE
   SELECT document_node_id,document_version INTO STRICT node,revision FROM public.hr_policies WHERE id=NEW.policy_id;
 END IF;
 IF node IS NULL AND revision IS NULL THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT FROM public.drive_nodes WHERE id=node AND current_version=revision AND is_locked AND NOT is_trashed
    AND node_type='FILE' AND nullif(sha256_checksum,'') IS NOT NULL)
 THEN RAISE EXCEPTION 'Policy file unavailable or changed'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_policy_attachment BEFORE INSERT OR UPDATE ON public.hr_policies
 FOR EACH ROW EXECUTE FUNCTION public.guard_policy_file();
CREATE TRIGGER check_receipt_attachment BEFORE INSERT ON public.hr_policy_acknowledgements
 FOR EACH ROW EXECUTE FUNCTION public.guard_policy_file();
COMMIT;
