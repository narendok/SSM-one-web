\set ON_ERROR_STOP on
-- Run against an empty disposable database.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '00000000-0000-4000-8000-000000000001'::uuid $$;
CREATE FUNCTION public.can_inward(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.next_document_number(text) RETURNS text LANGUAGE sql AS $$ SELECT gen_random_uuid()::text $$;
CREATE TABLE purchase_orders (id uuid PRIMARY KEY, po_number text, vendor_id uuid, status text);
CREATE TABLE purchase_order_items (id uuid PRIMARY KEY, po_id uuid, component_id uuid,
  quantity_ordered int, quantity_received int DEFAULT 0, quantity_rejected int DEFAULT 0, short_closed boolean DEFAULT false);
CREATE TABLE locations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), component_id uuid, location_type text, label text, quantity int);
CREATE TABLE goods_receipt_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grn_number text, po_id uuid,
  vendor_invoice_number text, vendor_invoice_date date, received_by uuid, storage_location_notes text, quality_status text);
CREATE TABLE goods_receipt_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grn_id uuid, po_item_id uuid,
  component_id uuid, location_id uuid, quantity_received int, lot_number text, date_code text, reel_id text,
  quantity_rejected int, rejection_reason text, rejection_note text, quality_status text);
CREATE TABLE inventory_lots (component_id uuid, grn_item_id uuid, location_id uuid, lot_number text, date_code text,
  reel_id text, quantity_received int, quantity_available int, quality_status text);
CREATE TABLE incoming_inspections (grn_id uuid, grn_item_id uuid, vendor_id uuid, status text, applicability_reason text);
CREATE TABLE stock_history (component_id uuid, location_id uuid, delta int, action text, note text, user_id uuid);
CREATE TABLE inventory_transaction_requests (request_key uuid PRIMARY KEY, transaction_type text, requested_by uuid,
  payload_hash text, result jsonb);
CREATE FUNCTION public.inventory_payload_hash(jsonb) RETURNS text LANGUAGE sql AS $$ SELECT $1::text $$;
CREATE FUNCTION public.inventory_request_result(uuid, text, jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT result FROM inventory_transaction_requests WHERE request_key = $1 AND transaction_type = $2 AND payload_hash = $3::text
$$;

\ir ../20261221_require_grn_storage_location.sql

DO $$
DECLARE
  po uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  part uuid := gen_random_uuid();
  wrong_bin uuid := gen_random_uuid();
  receipt_key uuid := gen_random_uuid();
  input jsonb;
  receipt jsonb;
BEGIN
  INSERT INTO purchase_orders VALUES (po, 'PO-1', gen_random_uuid(), 'SENT');
  INSERT INTO purchase_order_items (id, po_id, component_id, quantity_ordered) VALUES (line, po, part, 5);
  INSERT INTO locations VALUES (wrong_bin, gen_random_uuid(), 'store', 'Other part', 0);
  input := jsonb_build_object('po_item_id', line, 'component_id', part, 'quantity', 4,
    'quantity_rejected', 1, 'rejection_reason', 'damaged', 'location_label', '   ');

  BEGIN
    PERFORM public.create_grn(po, 'INV-1', NULL, NULL, jsonb_build_array(input), receipt_key);
    RAISE EXCEPTION 'Missing location accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'A storage location is required for accepted goods' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_grn(po, 'INV-1', NULL, NULL,
      jsonb_build_array(input || jsonb_build_object('location_id', wrong_bin)), receipt_key);
    RAISE EXCEPTION 'Wrong component location accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Storage location does not belong to the received component' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM goods_receipt_notes) OR EXISTS (SELECT 1 FROM inventory_transaction_requests)
    THEN RAISE EXCEPTION 'Rejected submissions left receipt state'; END IF;

  input := input || jsonb_build_object('location_label', '  Rack A2  ');
  receipt := public.create_grn(po, 'INV-1', NULL, NULL, jsonb_build_array(input), receipt_key);
  IF public.create_grn(po, 'INV-1', NULL, NULL, jsonb_build_array(input), receipt_key) IS DISTINCT FROM receipt
    OR (SELECT count(*) FROM goods_receipt_notes) <> 1
    OR (SELECT count(*) FROM incoming_inspections WHERE status = 'PENDING') <> 1
    OR (SELECT count(*) FROM stock_history) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM inventory_lots l JOIN locations b ON b.id = l.location_id
      WHERE l.component_id = part AND l.quality_status = 'QUALITY_HOLD' AND l.quantity_received = 4
        AND b.component_id = part AND b.quantity = 4 AND b.label = 'Rack A2'
    )
    OR NOT EXISTS (
      SELECT 1 FROM purchase_order_items WHERE id = line AND quantity_received = 4 AND quantity_rejected = 1
    )
    OR (SELECT status FROM purchase_orders WHERE id = po) <> 'RECEIVED'
    THEN RAISE EXCEPTION 'Receipt, stock, inspection or replay did not match'; END IF;
END;
$$;
SELECT 'GRN storage location acceptance passed' AS result;
