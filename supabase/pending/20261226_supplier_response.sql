-- Pending. Confirm deployed open-state vocabulary and caller policies before enabling the Web adapter.
BEGIN;
CREATE TABLE public.supplier_response_evidence (
 ncr_id uuid PRIMARY KEY REFERENCES public.supplier_ncrs(id),
 vendor_id uuid NOT NULL,
 source_revision timestamptz NOT NULL,
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 evidence_ref text NOT NULL,
 containment text NOT NULL,
 root_cause text NOT NULL,
 corrective_action text NOT NULL
);
ALTER TABLE public.supplier_response_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_response_evidence FROM PUBLIC, anon, authenticated;
CREATE POLICY response_read ON public.supplier_response_evidence FOR SELECT TO authenticated
 USING (EXISTS (SELECT FROM public.supplier_ncrs n WHERE n.id=ncr_id AND n.vendor_id=supplier_response_evidence.vendor_id));
GRANT SELECT ON public.supplier_response_evidence TO authenticated;

CREATE FUNCTION public.record_supplier_response(p_ncr uuid,p_vendor uuid,p_revision timestamptz,
 p_reference text,p_containment text,p_cause text,p_action text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE actor uuid := auth.uid(); n public.supplier_ncrs%ROWTYPE; input text;
BEGIN
 IF actor IS NULL OR NOT coalesce(
   (public.phase6_can_quality(actor) AND public.has_permission(actor,'quality.edit')) OR
   (public.can_purchase(actor) AND public.has_permission(actor,'procurement.edit')),false)
 THEN RAISE EXCEPTION 'Supplier response permission required' USING ERRCODE='42501'; END IF;
 FOREACH input IN ARRAY ARRAY[p_reference,p_containment,p_cause,p_action] LOOP
   IF coalesce(input,'') !~ '[^[:space:]]' OR length(input)>2000 THEN RAISE EXCEPTION 'Invalid response'; END IF;
 END LOOP;
 SELECT * INTO n FROM public.supplier_ncrs WHERE id=p_ncr AND vendor_id=p_vendor FOR UPDATE;
 IF NOT FOUND OR n.updated_at IS DISTINCT FROM p_revision OR p_revision IS NULL
   OR coalesce(n.status,'') NOT IN ('OPEN','PENDING') OR n.verified_at IS NOT NULL OR n.verified_by IS NOT NULL
   OR nullif(btrim(n.root_cause),'') IS NOT NULL OR nullif(btrim(n.corrective_action),'') IS NOT NULL
 THEN RAISE EXCEPTION 'Refresh NCR before recording response' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.supplier_response_evidence(ncr_id,vendor_id,source_revision,recorded_by,evidence_ref,containment,root_cause,corrective_action)
 VALUES(n.id,n.vendor_id,p_revision,actor,btrim(p_reference),btrim(p_containment),btrim(p_cause),btrim(p_action));
 UPDATE public.supplier_ncrs SET root_cause=btrim(p_cause),corrective_action=btrim(p_action),updated_at=clock_timestamp()
 WHERE id=n.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Response not recorded'; END IF;
 RETURN n.id;
END $$;
REVOKE ALL ON FUNCTION public.record_supplier_response(uuid,uuid,timestamptz,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_supplier_response(uuid,uuid,timestamptz,text,text,text,text) TO authenticated;
COMMIT;
