-- Disposable PostgreSQL only. Prior fixture ends with QA hold and a pending exception.
\ir ap_exception_requests_local_acceptance.sql
CREATE TABLE payment_milestones(id uuid PRIMARY KEY, vendor_id uuid,po_id uuid,currency text,amount numeric,
 requested_by uuid,status text,approved_by uuid,approved_at timestamptz,approval_notes text);
INSERT INTO payment_milestones SELECT md5(k)::uuid,md5('v')::uuid,md5('po')::uuid,'INR',10,
 md5('requester')::uuid,'DRAFT',null,null,null FROM unnest(ARRAY['advance','invoice']) k;
\ir ../20261231_ap_milestone_guard.sql
GRANT SELECT ON payment_milestones TO authenticated;
SET test.finance='yes';
UPDATE incoming_inspections SET status='ACCEPTED' WHERE grn_item_id=md5('1')::uuid;
INSERT INTO ap_milestone_bindings(milestone_id,reservation_id,document_revision,policy_revision)
 SELECT md5('invoice')::uuid,reservation_id,document_revision,policy_revision FROM ap_exception_requests;
DO $test$
DECLARE m uuid:=md5('invoice')::uuid;
BEGIN
 IF has_table_privilege('authenticated','ap_settlement_clearances','INSERT') THEN RAISE EXCEPTION 'Direct clearance'; END IF;
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid(),approval_notes='Approved after review' WHERE id=md5('advance')::uuid;
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid(),approval_notes='Approved after review' WHERE id=m;
 RAISE EXCEPTION 'Request alone released hold';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO ap_settlement_clearances(reservation_id,decision_id,reviewer,decided_at,milestone_amount,review_result)
 SELECT reservation_id,gen_random_uuid(),gen_random_uuid(),clock_timestamp(),10,review_result FROM ap_exception_requests;
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid(),approval_notes='Approved after review' WHERE id=m;
 RAISE EXCEPTION 'Unlinked exception accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET exception_request_id=(SELECT id FROM ap_exception_requests),reviewer=auth.uid();
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid(),approval_notes='Approved after review' WHERE id=m;
 RAISE EXCEPTION 'Self-approval accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET reviewer=gen_random_uuid();
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid(),approval_notes='Approved after review' WHERE id=m;
 BEGIN
 UPDATE payment_milestones SET requested_by=auth.uid() WHERE id=m;
 RAISE EXCEPTION 'Requester replaced';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 UPDATE payment_milestones SET status='PAID',approved_by=gen_random_uuid() WHERE id=m;
 RAISE EXCEPTION 'Approver replaced';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 UPDATE payment_milestones SET amount=11 WHERE id=m;
 RAISE EXCEPTION 'Bound amount changed';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE incoming_inspections SET status='HOLD';
 BEGIN
 UPDATE payment_milestones SET status='PAID' WHERE id=m;
 RAISE EXCEPTION 'Stale QA accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE incoming_inspections SET status='ACCEPTED';
 -- These mutations preserve the review category and revision IDs.
 BEGIN
 UPDATE ap_verified_line_snapshot SET tax=tax+1;
 UPDATE payment_milestones SET status='PAID',approval_notes='Payment reference: UTR-TAX' WHERE id=m;
 RAISE EXCEPTION 'Repriced tax accepted';
 EXCEPTION WHEN check_violation THEN IF sqlerrm<>'Settlement evidence changed since approval' THEN RAISE;END IF;END;
 BEGIN
 UPDATE incoming_inspections SET disposition_by=gen_random_uuid();
 UPDATE payment_milestones SET status='PAID',approval_notes='Payment reference: UTR-QA' WHERE id=m;
 RAISE EXCEPTION 'Replaced QA reviewer accepted';
 EXCEPTION WHEN check_violation THEN IF sqlerrm<>'Settlement evidence changed since approval' THEN RAISE;END IF;END;
 BEGIN
 UPDATE ap_exception_requests SET reason='Changed after approval';
 UPDATE payment_milestones SET status='PAID',approval_notes='Payment reference: UTR-EX' WHERE id=m;
 RAISE EXCEPTION 'Changed exception accepted';
 EXCEPTION WHEN check_violation THEN IF sqlerrm<>'Settlement evidence changed since approval' THEN RAISE;END IF;END;
 UPDATE ap_settlement_clearances SET revoked_at=clock_timestamp();
 BEGIN
 UPDATE payment_milestones SET status='PAID' WHERE id=m;
 RAISE EXCEPTION 'Revoked authority accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET revoked_at=null;
 BEGIN
 UPDATE payment_milestones SET status='PAID' WHERE id=m;
 RAISE EXCEPTION 'Missing reference accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 UPDATE ap_settlement_clearances SET decision_id=gen_random_uuid();
 UPDATE payment_milestones SET status='PAID',approval_notes='Payment reference: UTR-1' WHERE id=m;
 RAISE EXCEPTION 'Changed approval accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 INSERT INTO ap_milestone_bindings(milestone_id,reservation_id,document_revision,policy_revision)
 SELECT m,reservation_id,document_revision,policy_revision FROM ap_verified_line_snapshot WHERE invoice_ref='A';
 RAISE EXCEPTION 'New line after approval accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 SET LOCAL TIME ZONE 'UTC';
 UPDATE payment_milestones SET status='PAID',approval_notes=E'Payment reference: UTR-1\nReconciled' WHERE id=m;
 BEGIN
 UPDATE payment_milestones SET approval_notes='Payment reference: replaced' WHERE id=m;
 RAISE EXCEPTION 'Paid history changed';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT count(*) FROM ap_milestone_history)<>2 OR NOT EXISTS(
   SELECT FROM ap_milestone_history WHERE event_type='APPROVED' AND notes='Approved after review' AND payment_reference IS NULL)
   OR NOT EXISTS(SELECT FROM ap_milestone_history WHERE event_type='PAID' AND payment_reference='UTR-1'
     AND evidence->0->>'outcome'='PRICE_AND_TAX_REVIEW')
 THEN RAISE EXCEPTION 'Approval or payment audit incomplete'; END IF;
 IF (SELECT status FROM payment_milestones WHERE id=m)<>'PAID' OR
    (SELECT status FROM payment_milestones WHERE id=md5('advance')::uuid)<>'APPROVED'
 THEN RAISE EXCEPTION 'Settlement or standalone advance failed'; END IF;
END $test$;

ALTER TABLE incoming_inspections ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspection_test ON incoming_inspections FOR SELECT TO authenticated USING
 (current_setting('test.receipts',true)='yes');
SET test.receipts='yes';
SET ROLE authenticated;
DO $check$
BEGIN
 IF (SELECT count(*) FROM ap_milestone_history)<>2 OR has_table_privilege('authenticated','ap_milestone_history','UPDATE')
 THEN RAISE EXCEPTION 'History access mismatch'; END IF;
 SET test.receipts='no';
 IF EXISTS(SELECT FROM ap_milestone_history) THEN RAISE EXCEPTION 'Restricted receipt history exposed'; END IF;
 SET test.receipts='yes';
 SET test.finance='no';
 IF EXISTS(SELECT FROM ap_milestone_history) THEN RAISE EXCEPTION 'History leaked'; END IF;
END $check$;
RESET ROLE;
