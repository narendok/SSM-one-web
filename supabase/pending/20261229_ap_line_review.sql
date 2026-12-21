-- Pending after 20261228. Only trusted Settings and verified invoice ingestion may
-- materialize these snapshots. No seed values, client writes or payment grants.
BEGIN;
CREATE TABLE public.ap_match_policy_snapshot (
 revision uuid PRIMARY KEY, currency text NOT NULL, decimal_places int NOT NULL CHECK(decimal_places BETWEEN 0 AND 8),
 price_allowance numeric NOT NULL CHECK(price_allowance>=0 AND price_allowance<'Infinity'::numeric),
 tax_allowance numeric NOT NULL CHECK(tax_allowance>=0 AND tax_allowance<'Infinity'::numeric),
 published_at timestamptz NOT NULL, published_by uuid NOT NULL
);
CREATE TABLE public.ap_verified_line_snapshot (
 reservation_id uuid PRIMARY KEY REFERENCES public.ap_receipt_reservations(id),
 document_revision uuid NOT NULL, line_ref text NOT NULL CHECK(btrim(line_ref)<>''),
 policy_revision uuid NOT NULL REFERENCES public.ap_match_policy_snapshot(revision),
 vendor_id uuid NOT NULL, invoice_ref text NOT NULL, currency text NOT NULL,
 receipt_item_id uuid NOT NULL, units bigint NOT NULL CHECK(units>0),
 unit_price numeric NOT NULL CHECK(unit_price>=0 AND unit_price<'Infinity'::numeric),
 tax numeric NOT NULL CHECK(tax>=0 AND tax<'Infinity'::numeric),
 -- Approved PO tax allocation for these units only. Never prorate header tax automatically.
 approved_tax numeric NOT NULL CHECK(approved_tax>=0 AND approved_tax<'Infinity'::numeric),
 tax_source_revision uuid NOT NULL, verified_by uuid NOT NULL, verified_at timestamptz NOT NULL,
 UNIQUE(document_revision,line_ref)
);
ALTER TABLE public.ap_match_policy_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ap_verified_line_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_match_policy_snapshot,public.ap_verified_line_snapshot FROM PUBLIC,anon,authenticated;
CREATE POLICY policy_read ON public.ap_match_policy_snapshot FOR SELECT TO authenticated
 USING(public.has_permission(auth.uid(),'finance.view'));
CREATE POLICY verified_line_read ON public.ap_verified_line_snapshot FOR SELECT TO authenticated
 USING(EXISTS(SELECT FROM public.ap_receipt_reservations r WHERE r.id=reservation_id));
GRANT SELECT ON public.ap_match_policy_snapshot,public.ap_verified_line_snapshot TO authenticated;

-- Compare all reservations, including rows outside the reader's visible subset.
-- Return only a boolean for the exact reservation accessible to this caller.
CREATE FUNCTION public.ap_quantity_current(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $body$
 SELECT EXISTS (
 SELECT FROM public.ap_receipt_reservations r
 JOIN public.purchase_order_items l ON l.id=r.line_id AND l.po_id=r.po_id
 JOIN public.goods_receipt_items g ON g.id=r.receipt_item_id AND g.po_item_id=l.id
 WHERE r.id=p_id AND public.has_permission(auth.uid(),'finance.view')
 AND (public.can_inward(auth.uid()) OR public.phase6_can_quality(auth.uid()))
 AND (SELECT sum(a.units) FROM public.ap_receipt_reservations a WHERE a.line_id=r.line_id)<=l.quantity_ordered
 AND (SELECT sum(a.units) FROM public.ap_receipt_reservations a WHERE a.receipt_item_id=r.receipt_item_id)<=g.quantity_received)
$body$;
REVOKE ALL ON FUNCTION public.ap_quantity_current(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ap_quantity_current(uuid) TO authenticated;
-- Advisory only. Existing holds are not cleared by this view.
CREATE VIEW public.ap_line_review WITH (security_invoker=true) AS
SELECT r.id AS reservation_id,r.po_id,r.line_id,r.receipt_item_id,s.document_revision,s.policy_revision,
 CASE
 WHEN s.reservation_id IS NULL THEN 'INVOICE_EVIDENCE_REQUIRED'
 WHEN p.revision IS NULL OR p.currency<>r.currency OR p.published_at>s.verified_at
   OR s.verified_at>statement_timestamp() THEN 'POLICY_REVIEW'
 WHEN s.vendor_id<>r.vendor_id OR s.invoice_ref<>r.invoice_ref OR s.currency<>r.currency
   OR s.receipt_item_id<>r.receipt_item_id OR s.units<>r.units OR s.unit_price<>r.unit_price THEN 'INVOICE_MISMATCH'
 WHEN o.id IS NULL OR o.approved_at IS NULL OR o.approved_by IS NULL OR coalesce(o.status,'') NOT IN ('PARTIALLY_RECEIVED','RECEIVED')
   OR l.id IS NULL OR l.unit_cost IS DISTINCT FROM r.po_price OR g.id IS NULL OR i.id IS NULL
   OR i.status IS DISTINCT FROM 'ACCEPTED' OR i.disposition_by IS NULL OR i.disposition_at IS DISTINCT FROM r.disposition_at
   OR NOT public.ap_quantity_current(r.id) THEN 'SOURCE_REVIEW'
 WHEN round(s.unit_price,p.decimal_places)>round(r.po_price+p.price_allowance,p.decimal_places)
   AND abs(round(s.tax,p.decimal_places)-round(s.approved_tax,p.decimal_places))>p.tax_allowance THEN 'PRICE_AND_TAX_REVIEW'
 WHEN round(s.unit_price,p.decimal_places)>round(r.po_price+p.price_allowance,p.decimal_places) THEN 'PRICE_REVIEW'
 WHEN abs(round(s.tax,p.decimal_places)-round(s.approved_tax,p.decimal_places))>p.tax_allowance THEN 'TAX_REVIEW'
 ELSE 'LINE_CHECKS_PASSED' END AS review_result
FROM public.ap_receipt_reservations r
LEFT JOIN public.ap_verified_line_snapshot s ON s.reservation_id=r.id
LEFT JOIN public.ap_match_policy_snapshot p ON p.revision=s.policy_revision
LEFT JOIN public.purchase_orders o ON o.id=r.po_id AND o.vendor_id=r.vendor_id AND o.currency=r.currency
LEFT JOIN public.purchase_order_items l ON l.id=r.line_id AND l.po_id=o.id
LEFT JOIN public.goods_receipt_items g ON g.id=r.receipt_item_id AND g.po_item_id=l.id AND g.component_id=l.component_id
LEFT JOIN public.goods_receipt_notes n ON n.id=g.grn_id AND n.po_id=o.id
LEFT JOIN public.incoming_inspections i ON i.id=r.inspection_id AND i.grn_item_id=g.id AND i.grn_id=n.id AND i.vendor_id=r.vendor_id;
REVOKE ALL ON public.ap_line_review FROM PUBLIC,anon;
GRANT SELECT ON public.ap_line_review TO authenticated;
COMMIT;
