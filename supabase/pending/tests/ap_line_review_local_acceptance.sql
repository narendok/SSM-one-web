-- Run in a fresh disposable database only.
\ir ap_reservations_local_acceptance.sql
GRANT SELECT ON purchase_order_items,goods_receipt_items,goods_receipt_notes TO authenticated;
\ir ../20261229_ap_line_review.sql
SET test.finance='yes';
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM ap_line_review WHERE review_result='INVOICE_EVIDENCE_REQUIRED')<>2 THEN RAISE EXCEPTION 'Missing evidence'; END IF;
 IF has_table_privilege('authenticated','ap_verified_line_snapshot','INSERT') OR
 has_table_privilege('authenticated','ap_match_policy_snapshot','UPDATE') THEN RAISE EXCEPTION 'Excess writes'; END IF;
END $$;
RESET ROLE;
INSERT INTO ap_match_policy_snapshot VALUES(md5('policy')::uuid,'INR',2,0,0.01,now()-interval '1 day',auth.uid());
INSERT INTO ap_verified_line_snapshot
 SELECT id,gen_random_uuid(),'1',md5('policy')::uuid,vendor_id,invoice_ref,currency,receipt_item_id,units,
 unit_price,CASE WHEN invoice_ref='A' THEN 1.01 ELSE 1.02 END,1,gen_random_uuid(),auth.uid(),now()
 FROM ap_receipt_reservations;
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM ap_line_review WHERE review_result='LINE_CHECKS_PASSED')<>1
 OR (SELECT count(*) FROM ap_line_review WHERE review_result='TAX_REVIEW')<>1 THEN RAISE EXCEPTION 'Rounding or tax threshold'; END IF;
 SET test.finance='no';
 IF EXISTS(SELECT FROM ap_line_review) THEN RAISE EXCEPTION 'Finance visibility'; END IF;
END $$;
RESET ROLE;
SET test.finance='yes';
UPDATE goods_receipt_items SET quantity_received=5;
SET ROLE authenticated;
DO $check$ BEGIN
 IF (SELECT count(*) FROM ap_line_review WHERE review_result='SOURCE_REVIEW')<>2 THEN RAISE EXCEPTION 'Cumulative receipt exposure'; END IF;
END $check$;
RESET ROLE;
UPDATE goods_receipt_items SET quantity_received=6;
UPDATE ap_match_policy_snapshot SET decimal_places=3;
UPDATE ap_verified_line_snapshot SET vendor_id=gen_random_uuid() WHERE invoice_ref='A';
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM ap_line_review WHERE review_result='PRICE_AND_TAX_REVIEW')<>1
 OR (SELECT count(*) FROM ap_line_review WHERE review_result='INVOICE_MISMATCH')<>1 THEN RAISE EXCEPTION 'Combined mismatch'; END IF;
END $$;
RESET ROLE;
UPDATE incoming_inspections SET status='HOLD';
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM ap_line_review WHERE review_result='SOURCE_REVIEW')<>1 THEN RAISE EXCEPTION 'Changed quality'; END IF;
END $$;
RESET ROLE;
