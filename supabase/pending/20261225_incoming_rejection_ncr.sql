-- Pending only. Verify the installed disposition RPC, supplier_ncr/QA numbering,
-- NCR defaults and trigger ordering on TEST before rollout. No grants or backfill.
-- Defer until the existing decision service has written its own NCR, if any.
BEGIN;
CREATE OR REPLACE FUNCTION public.ensure_rejected_receipt_ncr()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor uuid := auth.uid();
  inspection public.incoming_inspections%ROWTYPE;
  existing public.supplier_ncrs%ROWTYPE;
  business_number text;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NULL; END IF;
  SELECT * INTO STRICT inspection FROM public.incoming_inspections WHERE id = NEW.id FOR UPDATE;
  IF inspection.status IS DISTINCT FROM 'REJECTED' THEN RETURN NULL; END IF;
  -- Only a server-authored decision may supply the actor for a service transaction.
  IF actor IS NULL AND current_setting('role',true)='service_role' THEN
    SELECT reviewer INTO STRICT actor FROM public.iqc_decisions
      WHERE inspection_id=inspection.id AND decided_at=inspection.disposition_at
        AND outcome='REJECTED' AND findings IS NOT DISTINCT FROM inspection.findings;
  END IF;
  IF actor IS NULL OR actor IS DISTINCT FROM inspection.disposition_by
     OR NOT coalesce(public.has_permission(actor,'quality.edit'),false)
     OR inspection.disposition_at IS NULL THEN
    RAISE EXCEPTION 'Verified QA disposition required' USING ERRCODE='42501';
  END IF;
  IF coalesce(inspection.findings,'') !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'Rejection findings required';
  END IF;
  PERFORM 1 FROM public.goods_receipt_items i
    JOIN public.goods_receipt_notes r ON r.id=i.grn_id
    JOIN public.purchase_orders p ON p.id=r.po_id
    JOIN public.purchase_order_items l ON l.id=i.po_item_id AND l.po_id=p.id AND l.component_id=i.component_id
    WHERE i.id=inspection.grn_item_id AND r.id=inspection.grn_id AND p.vendor_id=inspection.vendor_id
    FOR SHARE OF i,r,p,l;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inspection source mismatch'; END IF;

  BEGIN
    SELECT * INTO STRICT existing FROM public.supplier_ncrs WHERE inspection_id=inspection.id FOR UPDATE;
    IF existing.vendor_id IS DISTINCT FROM inspection.vendor_id OR existing.grn_id IS DISTINCT FROM inspection.grn_id
       OR nullif(btrim(existing.ncr_number),'') IS NULL OR nullif(btrim(existing.issue_summary),'') IS NULL THEN
      RAISE EXCEPTION 'Linked supplier NCR requires reconciliation';
    END IF;
  EXCEPTION WHEN too_many_rows THEN
    RAISE EXCEPTION 'Multiple supplier NCRs require reconciliation';
  WHEN no_data_found THEN
    business_number := public.next_business_number(_entity_type=>'supplier_ncr',_department_code=>'QA');
    IF nullif(btrim(business_number),'') IS NULL THEN RAISE EXCEPTION 'Supplier NCR numbering unavailable'; END IF;
    INSERT INTO public.supplier_ncrs(ncr_number,inspection_id,grn_id,vendor_id,issue_summary,created_by)
    VALUES (business_number,inspection.id,inspection.grn_id,inspection.vendor_id,btrim(inspection.findings),actor);
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.ensure_rejected_receipt_ncr() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER rejected_receipt_ncr
AFTER UPDATE OF status ON public.incoming_inspections DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (NEW.status='REJECTED') EXECUTE FUNCTION public.ensure_rejected_receipt_ncr();
COMMIT;
