-- Pending after 20261230. Do not activate before trusted settlement classification,
-- historical binding reconciliation and matrix integration. Unbound milestones keep
-- existing behavior. Never infer a binding from free text or a shared PO.
BEGIN;
CREATE TABLE public.ap_milestone_bindings (
 milestone_id uuid NOT NULL REFERENCES public.payment_milestones(id),
 reservation_id uuid PRIMARY KEY REFERENCES public.ap_receipt_reservations(id),
 document_revision uuid NOT NULL, policy_revision uuid NOT NULL,
 bound_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ap_milestone_lookup ON public.ap_milestone_bindings(milestone_id);
ALTER TABLE public.ap_milestone_bindings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_milestone_bindings FROM PUBLIC,anon,authenticated;

-- Capture approval and payment separately, even when the legacy RPC reuses approval_notes.
CREATE TABLE public.ap_milestone_history (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 milestone_id uuid NOT NULL REFERENCES public.payment_milestones(id),
 event_type text NOT NULL CHECK(event_type IN ('APPROVED','PAID')),
 actor uuid NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 approver uuid NOT NULL, approved_at timestamptz NOT NULL,
 notes text, payment_reference text, evidence jsonb NOT NULL
);
ALTER TABLE public.ap_milestone_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_milestone_history FROM PUBLIC,anon,authenticated;
CREATE POLICY finance_history_read ON public.ap_milestone_history FOR SELECT TO authenticated USING (
 public.has_permission(auth.uid(),'finance.view') AND EXISTS (
 SELECT FROM public.payment_milestones m WHERE m.id=milestone_id)
 AND NOT EXISTS (
   SELECT FROM jsonb_array_elements(evidence) AS item
   WHERE NOT EXISTS (
     SELECT FROM public.ap_receipt_reservations r
     WHERE r.id=(item->>'reservation')::uuid
   )
 )
);
GRANT SELECT ON public.ap_milestone_history TO authenticated;

-- This attestation must come from the independently authorized approval matrix,
-- never from the applicant, a passing comparison, or an exception request.
CREATE TABLE public.ap_settlement_clearances (
 reservation_id uuid PRIMARY KEY REFERENCES public.ap_milestone_bindings(reservation_id),
 decision_id uuid NOT NULL, exception_request_id uuid REFERENCES public.ap_exception_requests(id), reviewer uuid NOT NULL, decided_at timestamptz NOT NULL,
 milestone_amount numeric NOT NULL CHECK(milestone_amount>0 AND milestone_amount<'Infinity'::numeric),
 review_result text NOT NULL, revoked_at timestamptz
);
ALTER TABLE public.ap_settlement_clearances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ap_settlement_clearances FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.validate_ap_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Settlement bindings are immutable'; END IF;
 PERFORM 1 FROM public.payment_milestones m
 JOIN public.ap_receipt_reservations r ON r.id=NEW.reservation_id AND r.po_id=m.po_id
   AND r.vendor_id=m.vendor_id AND r.currency=m.currency
 JOIN public.ap_verified_line_snapshot s ON s.reservation_id=r.id
   AND s.document_revision=NEW.document_revision AND s.policy_revision=NEW.policy_revision
 WHERE m.id=NEW.milestone_id AND m.status NOT IN ('APPROVED','PAID','CANCELLED','REJECTED','CLOSED')
 FOR UPDATE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Settlement binding mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_ap_binding() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_ap_binding BEFORE INSERT OR UPDATE OR DELETE ON public.ap_milestone_bindings
 FOR EACH ROW EXECUTE FUNCTION public.validate_ap_binding();

CREATE FUNCTION public.guard_ap_milestone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b record; clearance record; outcome text; evidence jsonb:='[]'; approved_evidence jsonb; reference text; exception_source jsonb;
BEGIN
 IF NOT EXISTS(SELECT FROM public.ap_milestone_bindings WHERE milestone_id=OLD.id) THEN RETURN NEW; END IF;
 IF NEW.requested_by IS DISTINCT FROM OLD.requested_by OR
    (OLD.status='APPROVED' AND NEW.status IN ('APPROVED','PAID') AND
      ROW(NEW.approved_by,NEW.approved_at) IS DISTINCT FROM ROW(OLD.approved_by,OLD.approved_at)) OR
    ROW(NEW.id,NEW.vendor_id,NEW.po_id,NEW.currency,NEW.amount) IS DISTINCT FROM
    ROW(OLD.id,OLD.vendor_id,OLD.po_id,OLD.currency,OLD.amount) OR
    (OLD.status='PAID' AND ROW(NEW.status,NEW.approved_by,NEW.approved_at,NEW.approval_notes)
      IS DISTINCT FROM ROW(OLD.status,OLD.approved_by,OLD.approved_at,OLD.approval_notes))
 THEN RAISE EXCEPTION 'Bound settlement changed' USING ERRCODE='23514'; END IF;
 IF NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status NOT IN ('PAID','APPROVED') THEN RETURN NEW; END IF;
 IF auth.uid() IS NULL OR NEW.approved_at IS NULL OR NEW.approved_by IS NULL OR
    NEW.approved_by IS NOT DISTINCT FROM NEW.requested_by OR
    (NEW.status='APPROVED' AND NEW.approved_by IS DISTINCT FROM auth.uid()) OR
    NOT coalesce(public.has_permission(auth.uid(),'finance.edit'),false)
    OR (NEW.status='PAID' AND (OLD.status IS DISTINCT FROM 'APPROVED' OR OLD.approved_by IS NULL OR OLD.approved_at IS NULL))
 THEN RAISE EXCEPTION 'Settlement approval required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.purchase_orders WHERE id=NEW.po_id FOR UPDATE;
 FOR b IN SELECT * FROM public.ap_milestone_bindings WHERE milestone_id=OLD.id ORDER BY reservation_id LOOP
   SELECT c.*,s.verified_at,r.actor,
     jsonb_build_object(
       'invoice_ref',r.invoice_ref,'line_ref',s.line_ref,'units',s.units,'unit_price',s.unit_price,
       'tax',s.tax,'approved_tax',s.approved_tax,'tax_revision',s.tax_source_revision,
       'verified_by',s.verified_by,'verified_at',extract(epoch from s.verified_at),
       'policy_publisher',p.published_by,'published_at',extract(epoch from p.published_at),
       'price_allowance',p.price_allowance,'tax_allowance',p.tax_allowance,'decimals',p.decimal_places,
       'po',r.po_id,'po_line',l.id,'po_price',l.unit_cost,'ordered',l.quantity_ordered,'vendor',r.vendor_id,
       'po_approver',o.approved_by,'po_approved_at',extract(epoch from o.approved_at),
       'receipt_invoice',to_jsonb(n)->>'vendor_invoice_number',
       'component',l.component_id,'grn',n.id,'receipt_item',g.id,'received',g.quantity_received,
       'inspection',i.id,'qa_reviewer',i.disposition_by,'accepted_at',extract(epoch from i.disposition_at),
       'reserved_by',r.actor
     ) as source INTO clearance
   FROM public.ap_settlement_clearances c
   JOIN public.ap_receipt_reservations r ON r.id=c.reservation_id
   JOIN public.ap_verified_line_snapshot s ON s.reservation_id=r.id
   JOIN public.ap_match_policy_snapshot p ON p.revision=s.policy_revision
   JOIN public.purchase_orders o ON o.id=r.po_id
   JOIN public.purchase_order_items l ON l.id=r.line_id
   JOIN public.goods_receipt_items g ON g.id=r.receipt_item_id
   JOIN public.goods_receipt_notes n ON n.id=g.grn_id
   JOIN public.incoming_inspections i ON i.id=r.inspection_id
   WHERE c.reservation_id=b.reservation_id AND r.po_id=NEW.po_id AND r.vendor_id=NEW.vendor_id
     AND r.currency=NEW.currency AND c.milestone_amount=NEW.amount AND c.revoked_at IS NULL
     AND s.document_revision=b.document_revision AND s.policy_revision=b.policy_revision
     AND c.decided_at>=greatest(b.bound_at,s.verified_at) AND c.decided_at<=clock_timestamp()
     AND c.reviewer<>r.actor AND c.reviewer<>s.verified_by AND c.reviewer IS DISTINCT FROM NEW.requested_by
   FOR SHARE OF c,r,s,p,l,g,n,i;
   IF NOT FOUND THEN RAISE EXCEPTION 'Invoice settlement on hold' USING ERRCODE='23514'; END IF;
   SELECT review_result INTO outcome FROM public.ap_line_review WHERE reservation_id=b.reservation_id;
   exception_source := null;
   IF clearance.exception_request_id IS NOT NULL THEN
     SELECT jsonb_build_object('reason',x.reason,'requester',x.requester,'requested_at',extract(epoch from x.requested_at))
       INTO exception_source FROM public.ap_exception_requests x
       WHERE x.id=clearance.exception_request_id AND x.reservation_id=b.reservation_id
         AND x.document_revision=b.document_revision AND x.policy_revision=b.policy_revision
         AND x.review_result=outcome AND x.requester<>clearance.reviewer AND x.requested_at<=clearance.decided_at
       FOR SHARE OF x;
     IF NOT FOUND THEN RAISE EXCEPTION 'Exception source mismatch' USING ERRCODE='23514'; END IF;
   END IF;
   IF outcome IS NULL OR outcome<>clearance.review_result OR
      (outcome<>'LINE_CHECKS_PASSED' AND NOT (
        outcome IN ('PRICE_REVIEW','TAX_REVIEW','PRICE_AND_TAX_REVIEW') AND exception_source IS NOT NULL))
   THEN RAISE EXCEPTION 'Recheck invoice evidence' USING ERRCODE='23514'; END IF;
   evidence := evidence || jsonb_build_array(jsonb_build_object(
     'reservation',b.reservation_id,'invoice',b.document_revision,'policy',b.policy_revision,
     'decision',clearance.decision_id,'reviewer',clearance.reviewer,'decided',extract(epoch from clearance.decided_at),
     'source',clearance.source,'exception_source',exception_source,
     'exception',clearance.exception_request_id,'outcome',outcome,'amount',NEW.amount,'currency',NEW.currency));
 END LOOP;
 IF NEW.status='PAID' THEN
   SELECT h.evidence INTO approved_evidence FROM public.ap_milestone_history h
    WHERE h.milestone_id=OLD.id AND h.event_type='APPROVED' AND h.approver=OLD.approved_by
      AND h.approved_at=OLD.approved_at ORDER BY h.recorded_at DESC LIMIT 1;
   IF approved_evidence IS DISTINCT FROM evidence THEN
     RAISE EXCEPTION 'Settlement evidence changed since approval' USING ERRCODE='23514';
   END IF;
   reference := btrim(substring(split_part(NEW.approval_notes,E'\n',1) FROM '^Payment reference: (.+)$'));
   IF coalesce(reference,'') !~ '[^[:space:]]' OR length(reference)>120 OR position(chr(13) in reference)>0 THEN
     RAISE EXCEPTION 'Payment reference required' USING ERRCODE='23514';
   END IF;
 END IF;
 INSERT INTO public.ap_milestone_history(milestone_id,event_type,actor,approver,approved_at,notes,payment_reference,evidence)
 VALUES(NEW.id,NEW.status,auth.uid(),NEW.approved_by,NEW.approved_at,NEW.approval_notes,reference,evidence);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_ap_milestone() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_ap_milestone BEFORE UPDATE ON public.payment_milestones
 FOR EACH ROW EXECUTE FUNCTION public.guard_ap_milestone();
COMMIT;
