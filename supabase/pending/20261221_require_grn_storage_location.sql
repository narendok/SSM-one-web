BEGIN;

CREATE OR REPLACE FUNCTION public.create_grn(_po_id uuid, _vendor_invoice_number text, _vendor_invoice_date date, _storage_notes text, _items jsonb, _idempotency_key uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); grn_id uuid; grn_no text; po_no text; po_vendor_id uuid; it jsonb; loc_id uuid; grn_item_id uuid; qty int; rej int; comp uuid; total int := 0; total_rej int := 0; remaining int; new_status text; payload jsonb; cached jsonb; result jsonb;
BEGIN
  IF uid IS NULL OR NOT public.can_inward(uid) THEN RAISE EXCEPTION 'Not allowed to record goods receipts'; END IF;
  IF jsonb_array_length(_items) = 0 THEN RAISE EXCEPTION 'No received items provided'; END IF;
  payload := jsonb_build_object('po_id', _po_id, 'vendor_invoice_number', _vendor_invoice_number, 'vendor_invoice_date', _vendor_invoice_date, 'storage_notes', _storage_notes, 'items', _items);
  IF _idempotency_key IS NOT NULL THEN cached := public.inventory_request_result(_idempotency_key, 'GRN', payload); IF cached IS NOT NULL THEN RETURN cached; END IF; END IF;
  SELECT po_number, vendor_id INTO po_no, po_vendor_id FROM public.purchase_orders WHERE id = _po_id AND status IN ('SENT','PARTIALLY_RECEIVED') FOR UPDATE;
  IF po_no IS NULL THEN RAISE EXCEPTION 'Purchase order not found'; END IF;
  PERFORM 1 FROM public.purchase_order_items WHERE po_id = _po_id ORDER BY id FOR UPDATE;
  grn_no := public.next_document_number('GRN');
  INSERT INTO public.goods_receipt_notes(grn_number, po_id, vendor_invoice_number, vendor_invoice_date, received_by, storage_location_notes, quality_status) VALUES (grn_no, _po_id, _vendor_invoice_number, _vendor_invoice_date, uid, _storage_notes, 'PENDING_IQC') RETURNING id INTO grn_id;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) AS x(value) ORDER BY value->>'po_item_id', value->>'component_id' LOOP
    qty := COALESCE((it->>'quantity')::int, 0); rej := COALESCE((it->>'quantity_rejected')::int, 0); comp := (it->>'component_id')::uuid;
    IF (qty <= 0 AND rej <= 0) OR comp IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.purchase_order_items WHERE id = NULLIF(it->>'po_item_id','')::uuid AND po_id = _po_id AND component_id = comp AND NOT short_closed) THEN RAISE EXCEPTION 'Received item does not belong to this purchase order'; END IF;
    IF qty + rej > COALESCE((SELECT quantity_ordered - quantity_received - quantity_rejected FROM public.purchase_order_items WHERE id = NULLIF(it->>'po_item_id','')::uuid), 0) THEN RAISE EXCEPTION 'Received quantity exceeds the outstanding purchase order quantity'; END IF;
    loc_id := NULLIF(it->>'location_id','')::uuid;
    IF loc_id IS NULL AND qty > 0 THEN
      IF NULLIF(btrim(it->>'location_label'), '') IS NULL THEN
        RAISE EXCEPTION 'A storage location is required for accepted goods';
      END IF;
      INSERT INTO public.locations(component_id, location_type, label, quantity)
      VALUES (comp, COALESCE(NULLIF(it->>'location_type',''), 'store'), btrim(it->>'location_label'), 0)
      RETURNING id INTO loc_id;
    END IF;
    IF loc_id IS NOT NULL THEN
      PERFORM 1 FROM public.locations WHERE id = loc_id AND component_id = comp FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Storage location does not belong to the received component'; END IF;
    END IF;
    INSERT INTO public.goods_receipt_items(grn_id, po_item_id, component_id, location_id, quantity_received, lot_number, date_code, reel_id, quantity_rejected, rejection_reason, rejection_note, quality_status) VALUES (grn_id, NULLIF(it->>'po_item_id','')::uuid, comp, loc_id, qty, NULLIF(it->>'lot_number',''), NULLIF(it->>'date_code',''), NULLIF(it->>'reel_id',''), rej, NULLIF(it->>'rejection_reason',''), NULLIF(it->>'rejection_note',''), CASE WHEN qty > 0 THEN 'QUALITY_HOLD' ELSE 'REJECTED' END) RETURNING id INTO grn_item_id;
    IF qty > 0 THEN UPDATE public.purchase_order_items SET quantity_received = quantity_received + qty WHERE id = NULLIF(it->>'po_item_id','')::uuid; UPDATE public.locations SET quantity = quantity + qty WHERE id = loc_id; INSERT INTO public.inventory_lots(component_id, grn_item_id, location_id, lot_number, date_code, reel_id, quantity_received, quantity_available, quality_status) VALUES (comp, grn_item_id, loc_id, NULLIF(it->>'lot_number',''), NULLIF(it->>'date_code',''), NULLIF(it->>'reel_id',''), qty, qty, 'QUALITY_HOLD'); INSERT INTO public.incoming_inspections(grn_id, grn_item_id, vendor_id, status, applicability_reason) VALUES (grn_id, grn_item_id, po_vendor_id, 'PENDING', 'Generated automatically from GRN'); INSERT INTO public.stock_history(component_id, location_id, delta, action, note, user_id) VALUES (comp, loc_id, qty, 'inward_quality_hold', grn_no || ' (' || po_no || ') pending incoming quality', uid); total := total + qty; END IF;
    IF rej > 0 THEN UPDATE public.purchase_order_items SET quantity_rejected = quantity_rejected + rej WHERE id = NULLIF(it->>'po_item_id','')::uuid; total_rej := total_rej + rej; END IF;
  END LOOP;
  SELECT COUNT(*) INTO remaining FROM public.purchase_order_items WHERE po_id = _po_id AND NOT short_closed AND quantity_received + quantity_rejected < quantity_ordered;
  new_status := CASE WHEN remaining = 0 THEN 'RECEIVED' ELSE 'PARTIALLY_RECEIVED' END; UPDATE public.purchase_orders SET status = new_status WHERE id = _po_id;
  result := jsonb_build_object('grn_id', grn_id, 'grn_number', grn_no, 'total_quantity', total, 'total_rejected', total_rej, 'po_status', new_status);
  IF _idempotency_key IS NOT NULL THEN INSERT INTO public.inventory_transaction_requests(request_key, transaction_type, requested_by, payload_hash, result) VALUES (_idempotency_key, 'GRN', uid, public.inventory_payload_hash(payload), result); END IF;
  RETURN result;
END;
$$;

COMMIT;
