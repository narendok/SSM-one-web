-- Disposable empty database only. Simulates existing RPC writes and number service.
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT '00000000-0000-4000-8000-000000000001'::uuid$$;
CREATE FUNCTION has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT $1=auth.uid() AND $2='quality.edit' AND current_setting('test.allowed')='yes'$$;
SET test.allowed='yes';
CREATE FUNCTION next_business_number(_entity_type text,_department_code text) RETURNS text LANGUAGE sql AS $$
 SELECT CASE WHEN $1='supplier_ncr' AND $2='QA' THEN 'TEST-'||gen_random_uuid()::text END $$;
CREATE TABLE incoming_inspections(id int PRIMARY KEY,status text,disposition_by uuid,disposition_at timestamptz,findings text,grn_item_id int,grn_id int,vendor_id int);
CREATE TABLE supplier_ncrs(ncr_number text UNIQUE,inspection_id int,grn_id int,vendor_id int,issue_summary text,created_by uuid);
CREATE TABLE goods_receipt_items(id int,grn_id int,po_item_id int,component_id int);
CREATE TABLE goods_receipt_notes(id int,po_id int);
CREATE TABLE purchase_orders(id int,vendor_id int);
CREATE TABLE purchase_order_items(id int,po_id int,component_id int);
INSERT INTO goods_receipt_items VALUES(1,2,3,4);
INSERT INTO goods_receipt_notes VALUES(2,5);
INSERT INTO purchase_orders VALUES(5,6);
INSERT INTO purchase_order_items VALUES(3,5,4);
INSERT INTO incoming_inspections SELECT n,'PENDING',auth.uid(),now(),' casing crack ',1,2,6 FROM generate_series(1,8) n;
\ir ../20261225_incoming_rejection_ncr.sql
UPDATE incoming_inspections SET status='HOLD' WHERE id=1;
UPDATE incoming_inspections SET status='ACCEPTED' WHERE id=2;
UPDATE incoming_inspections SET status='REJECTED' WHERE id=3;
UPDATE incoming_inspections SET status='REJECTED' WHERE id=3;
BEGIN;
UPDATE incoming_inspections SET status='REJECTED' WHERE id=4;
INSERT INTO supplier_ncrs VALUES('original',4,2,6,'original finding',auth.uid());
COMMIT;
DO $$
BEGIN
 IF (SELECT count(*) FROM supplier_ncrs)<>2 OR NOT EXISTS(SELECT FROM supplier_ncrs WHERE inspection_id=3 AND created_by=auth.uid() AND grn_id=2 AND vendor_id=6 AND issue_summary='casing crack' AND ncr_number LIKE 'TEST-%')
 OR NOT EXISTS(SELECT FROM supplier_ncrs WHERE inspection_id=4 AND ncr_number='original' AND issue_summary='original finding')
 THEN RAISE EXCEPTION 'NCR coverage failed'; END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 BEGIN
 UPDATE incoming_inspections SET status='REJECTED',vendor_id=7 WHERE id=5;
 RAISE EXCEPTION 'Mismatch accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Inspection source mismatch' THEN RAISE; END IF; END;
 BEGIN
 UPDATE incoming_inspections SET status='REJECTED',findings=E' \t' WHERE id=6;
 RAISE EXCEPTION 'Blank findings accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Rejection findings required' THEN RAISE; END IF; END;
 INSERT INTO supplier_ncrs VALUES ('a',7,2,6,'a',auth.uid()),('b',7,2,6,'b',auth.uid());
 BEGIN
 UPDATE incoming_inspections SET status='REJECTED' WHERE id=7;
 RAISE EXCEPTION 'Duplicate accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Multiple supplier NCRs require reconciliation' THEN RAISE; END IF; END;
 SET test.allowed='no';
 BEGIN
 UPDATE incoming_inspections SET status='REJECTED' WHERE id=8;
 RAISE EXCEPTION 'Access allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT FROM incoming_inspections WHERE id>=5 AND status<>'PENDING') OR (SELECT count(*) FROM supplier_ncrs)<>4 THEN RAISE EXCEPTION 'Rollback failed'; END IF;
END $$;
