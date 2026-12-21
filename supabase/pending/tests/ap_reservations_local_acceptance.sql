-- Empty disposable cluster only.
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT md5('user')::uuid$$;
CREATE FUNCTION has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.finance',true)='yes'$$;
CREATE FUNCTION can_inward(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE FUNCTION phase6_can_quality(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE TABLE purchase_orders(id uuid PRIMARY KEY,vendor_id uuid,currency text,approved_by uuid,approved_at timestamptz,status text);
CREATE TABLE purchase_order_items(id uuid PRIMARY KEY,po_id uuid,component_id uuid,quantity_ordered int,unit_cost numeric);
CREATE TABLE goods_receipt_notes(id uuid PRIMARY KEY,po_id uuid);
CREATE TABLE goods_receipt_items(id uuid PRIMARY KEY,grn_id uuid,po_item_id uuid,component_id uuid,quantity_received int);
CREATE TABLE incoming_inspections(id uuid PRIMARY KEY,grn_item_id uuid,grn_id uuid,vendor_id uuid,status text,disposition_by uuid,disposition_at timestamptz);
INSERT INTO purchase_orders VALUES(md5('po')::uuid,md5('v')::uuid,'INR',auth.uid(),now(),'RECEIVED');
INSERT INTO purchase_order_items VALUES(md5('line')::uuid,md5('po')::uuid,md5('c')::uuid,10,5);
INSERT INTO goods_receipt_notes VALUES(md5('g')::uuid,md5('po')::uuid);
INSERT INTO goods_receipt_items SELECT md5(n::text)::uuid,md5('g')::uuid,md5('line')::uuid,md5('c')::uuid,6 FROM generate_series(1,3)n;
INSERT INTO incoming_inspections SELECT gen_random_uuid(),id,grn_id,md5('v')::uuid,CASE WHEN id=md5('3')::uuid THEN 'HOLD' ELSE 'ACCEPTED' END,auth.uid(),now() FROM goods_receipt_items;
GRANT SELECT ON purchase_orders,incoming_inspections TO authenticated;
\ir ../20261228_ap_reservations.sql
SET ROLE authenticated;
DO $$
DECLARE po uuid:=md5('po')::uuid; item uuid:=md5('1')::uuid; req uuid:=gen_random_uuid(); saved uuid;
BEGIN
 BEGIN
 PERFORM reserve_ap_receipt(req,po,item,'A',4,5,'INR');
 RAISE EXCEPTION 'Permission bypass';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET test.finance='yes';
 saved:=reserve_ap_receipt(req,po,item,'A',4,5,'INR');
 IF saved IS DISTINCT FROM reserve_ap_receipt(req,po,item,'A',4,5,'INR') THEN RAISE EXCEPTION 'Replay'; END IF;
 BEGIN
 PERFORM reserve_ap_receipt(gen_random_uuid(),po,item,' a ',1,5,'INR');
 RAISE EXCEPTION 'Duplicate';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM reserve_ap_receipt(gen_random_uuid(),po,item,'B',3,5,'INR');
 RAISE EXCEPTION 'Receipt exceeded';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 PERFORM reserve_ap_receipt(gen_random_uuid(),po,md5('3')::uuid,'C',1,5,'INR');
 RAISE EXCEPTION 'Held stock accepted';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM reserve_ap_receipt(gen_random_uuid(),po,item,'B',2,5.001,'INR');
 IF NOT EXISTS(SELECT FROM ap_receipt_reservations WHERE hold_reason='PRICE_REVIEW') THEN RAISE EXCEPTION 'Missing price hold'; END IF;
 BEGIN
 PERFORM reserve_ap_receipt(gen_random_uuid(),po,md5('2')::uuid,'D',5,5,'INR');
 RAISE EXCEPTION 'Order exceeded';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
CREATE FUNCTION race_bill() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 SET LOCAL test.finance='yes';
 PERFORM reserve_ap_receipt(gen_random_uuid(),md5('po')::uuid,md5('2')::uuid,gen_random_uuid()::text,4,5,'INR');
 PERFORM pg_sleep(0.3);
EXCEPTION WHEN check_violation THEN NULL;
END $$;
