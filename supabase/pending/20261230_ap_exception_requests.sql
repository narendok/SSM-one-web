-- Pending after 20261229. Requests only. An accepted approval-matrix adapter must
-- independently check current evidence and authority before routing or deciding.
BEGIN;
CREATE TABLE public.ap_exception_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reservation_id uuid NOT NULL REFERENCES public.ap_receipt_reservations(id),
 document_revision uuid NOT NULL, policy_revision uuid NOT NULL,
 review_result text NOT NULL CHECK(review_result IN ('PRICE_REVIEW','TAX_REVIEW','PRICE_AND_TAX_REVIEW')),
 reason text NOT NULL, requester uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(reservation_id,document_revision,policy_revision,review_result)
);
ALTER TABLE public.ap_exception_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_exception_requests FROM PUBLIC,anon,authenticated;
CREATE POLICY request_read ON public.ap_exception_requests FOR SELECT TO authenticated USING (
 EXISTS(SELECT FROM public.ap_receipt_reservations r WHERE r.id=reservation_id)
);
GRANT SELECT ON public.ap_exception_requests TO authenticated;
CREATE FUNCTION public.request_ap_exception(p_reservation uuid,p_document uuid,p_policy uuid,p_result text,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid:=auth.uid(); result uuid; current_line record;
BEGIN
 IF uid IS NULL OR NOT coalesce(public.has_permission(uid,'finance.view') AND public.has_permission(uid,'finance.edit')
    AND (public.can_inward(uid) OR public.phase6_can_quality(uid)),false)
 THEN RAISE EXCEPTION 'Finance and receipt access required' USING ERRCODE='42501'; END IF;
 IF p_result IS NULL OR p_result NOT IN ('PRICE_REVIEW','TAX_REVIEW','PRICE_AND_TAX_REVIEW')
    OR coalesce(p_reason,'') !~ '[^[:space:]]' OR length(p_reason)>2000
 THEN RAISE EXCEPTION 'Price or tax variance and audit reason required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.ap_receipt_reservations r
 JOIN public.ap_verified_line_snapshot s ON s.reservation_id=r.id
 JOIN public.ap_match_policy_snapshot p ON p.revision=s.policy_revision
 JOIN public.purchase_orders o ON o.id=r.po_id
 JOIN public.purchase_order_items l ON l.id=r.line_id
 JOIN public.goods_receipt_items g ON g.id=r.receipt_item_id
 JOIN public.goods_receipt_notes n ON n.id=g.grn_id
 JOIN public.incoming_inspections i ON i.id=r.inspection_id
 WHERE r.id=p_reservation FOR UPDATE OF r FOR SHARE OF s,p,o,l,g,n,i;
 SELECT * INTO STRICT current_line FROM public.ap_line_review WHERE reservation_id=p_reservation;
 IF current_line.document_revision IS DISTINCT FROM p_document OR current_line.policy_revision IS DISTINCT FROM p_policy
   OR current_line.review_result IS DISTINCT FROM p_result
 THEN RAISE EXCEPTION 'Refresh invoice review' USING ERRCODE='22023'; END IF;
 SELECT id INTO result FROM public.ap_exception_requests WHERE reservation_id=p_reservation
   AND document_revision=p_document AND policy_revision=p_policy AND review_result=p_result
   AND requester=uid AND reason=btrim(p_reason);
 IF FOUND THEN RETURN result; END IF;
 INSERT INTO public.ap_exception_requests(reservation_id,document_revision,policy_revision,review_result,reason,requester)
 VALUES(p_reservation,p_document,p_policy,p_result,btrim(p_reason),uid) RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.request_ap_exception(uuid,uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_ap_exception(uuid,uuid,uuid,text,text) TO authenticated;
COMMIT;
