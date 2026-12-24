-- Pending isolated review. Depends on 20261005 client scope checks. No submission or Sales writes.
BEGIN;
CREATE TABLE public.external_intake_drafts(
 actor uuid NOT NULL, contact uuid NOT NULL, customer uuid NOT NULL, opportunity uuid NOT NULL,
 revision int NOT NULL, body jsonb NOT NULL CHECK(jsonb_typeof(body)='object' AND octet_length(body::text)<=4194304),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor,contact,customer,opportunity)
);
ALTER TABLE public.external_intake_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.external_intake_drafts FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.private_intake_draft(p_customer uuid,p_opportunity uuid,p_expected int DEFAULT NULL,p_body jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid(); cid uuid:=public.external_current_contact_id(uid); d public.external_intake_drafts%ROWTYPE;
BEGIN
 IF uid IS NULL OR cid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text||p_opportunity::text,0));
 IF public.external_requirement_scope_allows(p_opportunity,p_customer) IS NOT TRUE OR NOT EXISTS (
 SELECT FROM public.external_parties p JOIN public.sales_opportunities o ON o.customer_id=p.customer_id
 JOIN public.external_contacts c ON c.external_party_id=p.id
 WHERE c.id=cid AND c.user_id=uid AND c.active AND c.portal_enabled AND p.active AND p.customer_id=p_customer AND o.id=p_opportunity
 ) THEN RAISE EXCEPTION 'Inactive or mismatched intake scope'; END IF;
 SELECT * INTO d FROM public.external_intake_drafts
 WHERE actor=uid AND contact=cid AND customer=p_customer AND opportunity=p_opportunity;
 IF p_body IS NOT NULL THEN
   IF p_expected IS DISTINCT FROM coalesce(d.revision,0) THEN
     IF p_expected=d.revision-1 AND p_body=d.body THEN RETURN jsonb_build_object('revision',d.revision,'body',d.body); END IF;
     RAISE EXCEPTION 'Draft changed' USING ERRCODE='40001';
   END IF;
   INSERT INTO public.external_intake_drafts(actor,contact,customer,opportunity,revision,body)
   VALUES(uid,cid,p_customer,p_opportunity,p_expected+1,p_body)
   ON CONFLICT(actor,contact,customer,opportunity) DO UPDATE SET body=excluded.body,revision=excluded.revision,updated_at=now() RETURNING * INTO d;
 END IF;
 RETURN jsonb_build_object('revision',coalesce(d.revision,0),'body',d.body);
END $$;
REVOKE ALL ON FUNCTION public.private_intake_draft(uuid,uuid,int,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.private_intake_draft(uuid,uuid,int,jsonb) TO authenticated;
COMMIT;
