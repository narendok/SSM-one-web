-- Pending review only. Reservations are holds, never payment or settlement authority.
-- Before activation reconcile historical allocations and validate source RLS and reversal workflow.
BEGIN;
CREATE TABLE public.ap_receipt_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor uuid NOT NULL, request_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 po_id uuid NOT NULL REFERENCES public.purchase_orders(id),
 line_id uuid NOT NULL REFERENCES public.purchase_order_items(id),
 receipt_item_id uuid NOT NULL REFERENCES public.goods_receipt_items(id),
 inspection_id uuid NOT NULL REFERENCES public.incoming_inspections(id),
 disposition_at timestamptz NOT NULL, vendor_id uuid NOT NULL, invoice_ref text NOT NULL,
 units bigint NOT NULL CHECK(units>0), currency text NOT NULL, unit_price numeric NOT NULL,
 po_price numeric NOT NULL, hold_reason text NOT NULL,
 UNIQUE(actor,request_id), UNIQUE(vendor_id,invoice_ref,receipt_item_id)
);
CREATE INDEX ap_reserved_line ON public.ap_receipt_reservations(line_id);
ALTER TABLE public.ap_receipt_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_receipt_reservations FROM PUBLIC,anon,authenticated;
CREATE POLICY finance_read ON public.ap_receipt_reservations FOR SELECT TO authenticated USING (
 public.has_permission(auth.uid(),'finance.view') AND EXISTS (
 SELECT FROM public.incoming_inspections i WHERE i.id=inspection_id AND i.grn_item_id=receipt_item_id)
 AND EXISTS (SELECT FROM public.purchase_orders p WHERE p.id=po_id AND p.vendor_id=ap_receipt_reservations.vendor_id));
GRANT SELECT ON public.ap_receipt_reservations TO authenticated;

CREATE FUNCTION public.reserve_ap_receipt(p_request uuid,p_order uuid,p_item uuid,p_invoice text,
 p_units bigint,p_price numeric,p_currency text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 uid uuid:=auth.uid(); ref text:=upper(btrim(p_invoice)); src record;
 prior public.ap_receipt_reservations%ROWTYPE; used_line numeric; used_item numeric; result uuid;
BEGIN
 IF uid IS NULL OR NOT coalesce(public.has_permission(uid,'finance.edit') AND public.has_permission(uid,'finance.view')
   AND (public.can_inward(uid) OR public.phase6_can_quality(uid)),false)
 THEN RAISE EXCEPTION 'Finance and receipt access required' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation') <> 'read committed' OR p_request IS NULL OR
   coalesce(ref,'') !~ '[^[:space:]]' OR length(ref)>150 OR p_units IS NULL OR p_units<=0 OR
   p_price IS NULL OR p_price<0 OR p_price::text IN ('Infinity','NaN') OR p_currency IS NULL
 THEN RAISE EXCEPTION 'Invalid reservation'; END IF;

 -- Serialize all allocations for the same PO before computing cumulative usage.
 PERFORM 1 FROM public.purchase_orders WHERE id=p_order FOR UPDATE;
 SELECT p.vendor_id,p.currency,l.id AS line_id,l.quantity_ordered,l.unit_cost,
   r.quantity_received,i.id AS inspection_id,i.disposition_at
 INTO STRICT src FROM public.purchase_orders p
 JOIN public.purchase_order_items l ON l.po_id=p.id
 JOIN public.goods_receipt_notes g ON g.po_id=p.id
 JOIN public.goods_receipt_items r ON r.grn_id=g.id AND r.po_item_id=l.id AND r.component_id=l.component_id
 JOIN public.incoming_inspections i ON i.grn_item_id=r.id AND i.grn_id=g.id AND i.vendor_id=p.vendor_id
 WHERE p.id=p_order AND r.id=p_item AND p.approved_by IS NOT NULL AND p.approved_at IS NOT NULL
   AND p.status IN ('PARTIALLY_RECEIVED','RECEIVED') AND p.currency=p_currency
   AND i.status='ACCEPTED' AND i.disposition_at IS NOT NULL AND i.disposition_by IS NOT NULL
   AND r.quantity_received>0 AND l.quantity_ordered>0 AND l.unit_cost>=0
 FOR SHARE OF l,g,r,i;
 SELECT * INTO prior FROM public.ap_receipt_reservations WHERE actor=uid AND request_id=p_request;
 IF FOUND THEN
   IF prior.po_id=p_order AND prior.receipt_item_id=p_item AND prior.units=p_units AND prior.unit_price=p_price
      AND prior.invoice_ref=ref AND prior.currency=p_currency AND prior.vendor_id=src.vendor_id
      AND prior.line_id=src.line_id AND prior.inspection_id=src.inspection_id AND prior.disposition_at=src.disposition_at
      AND prior.po_price=src.unit_cost THEN RETURN prior.id; END IF;
   RAISE EXCEPTION 'Reservation request changed';
 END IF;
 SELECT coalesce(sum(units) FILTER(WHERE line_id=src.line_id),0),
        coalesce(sum(units) FILTER(WHERE receipt_item_id=p_item),0)
 INTO used_line,used_item FROM public.ap_receipt_reservations WHERE line_id=src.line_id OR receipt_item_id=p_item;
 IF used_line+p_units>src.quantity_ordered OR used_item+p_units>src.quantity_received
 THEN RAISE EXCEPTION 'Insufficient approved or accepted units' USING ERRCODE='23514'; END IF;
 INSERT INTO public.ap_receipt_reservations(actor,request_id,po_id,line_id,receipt_item_id,inspection_id,
   disposition_at,vendor_id,invoice_ref,units,currency,unit_price,po_price,hold_reason)
 VALUES(uid,p_request,p_order,src.line_id,p_item,src.inspection_id,src.disposition_at,src.vendor_id,ref,p_units,
   p_currency,p_price,src.unit_cost,CASE WHEN p_price>src.unit_cost THEN 'PRICE_REVIEW' ELSE 'MATCH_REVIEW' END)
 RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.reserve_ap_receipt(uuid,uuid,uuid,text,bigint,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reserve_ap_receipt(uuid,uuid,uuid,text,bigint,numeric,text) TO authenticated;
COMMIT;
