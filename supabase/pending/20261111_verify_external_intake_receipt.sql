-- Pending isolated acceptance. Return only the caller's matching original receipt.
BEGIN;
CREATE FUNCTION public.verify_external_intake_receipt(
 p_opportunity_id uuid,p_customer_id uuid,p_title text,p_customer_reference text,
 p_requirement_data jsonb,p_request_key uuid,p_requirement_id uuid
) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.requirement_id
 FROM public.external_requirement_submission_requests s
 JOIN public.customer_requirements r ON r.id=s.requirement_id AND r.customer_id=s.customer_id AND r.opportunity_id=s.opportunity_id
 JOIN public.sales_opportunities o ON o.id=s.opportunity_id AND o.customer_id=s.customer_id
 JOIN public.external_parties p ON p.customer_id=s.customer_id AND p.id=public.external_current_party_id()
 WHERE s.requested_by=auth.uid() AND s.external_contact_id=public.external_current_contact_id(auth.uid())
   AND s.request_key=p_request_key AND s.requirement_id=p_requirement_id
   AND s.customer_id=p_customer_id AND s.opportunity_id=p_opportunity_id
   AND public.external_requirement_scope_allows(p_opportunity_id,p_customer_id)
   AND s.payload_canonical=public.external_requirement_submission_canonical_payload(
     p_opportunity_id,p_customer_id,p_title,p_customer_reference,p_requirement_data)
   AND (SELECT count(*) FROM public.customer_requirement_revisions v WHERE v.requirement_id=s.requirement_id AND v.revision_number=1)=1
   AND EXISTS(SELECT FROM public.customer_requirement_revisions v
     WHERE v.requirement_id=s.requirement_id AND v.revision_number=1 AND v.created_by=s.requested_by
       AND v.requirement_data=p_requirement_data AND v.status='submitted')
$$;
REVOKE ALL ON FUNCTION public.verify_external_intake_receipt(uuid,uuid,text,text,jsonb,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.verify_external_intake_receipt(uuid,uuid,text,text,jsonb,uuid,uuid) TO authenticated;
COMMIT;
