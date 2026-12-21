-- Disposable PostgreSQL only. Prior fixture ends with QA hold and a pending exception.
\ir ap_exception_requests_local_acceptance.sql
CREATE TABLE payment_milestones(id uuid PRIMARY KEY, vendor_id uuid,po_id uuid,currency text,amount numeric,
 requested_by uuid,status text,approved_by uuid,approved_at timestamptz);
INSERT INTO payment_milestones SELECT md5(k)::uuid,md5('v')::uuid,md5('po')::uuid,'INR',10,
 md5('requester')::uuid,'DRAFT',null,null FROM unnest(ARRAY['advance','invoice']) k;
\ir ../20261231_ap_milestone_guard.sql
SET test.finance='yes';
UPDATE incoming_inspections SET status='ACCEPTED' WHERE grn_item_id=md5('1')::uuid;
INSERT INTO ap_milestone_bindings(milestone_id,reservation_id,document_revision,policy_revision)
 SELECT md5('invoice')::uuid,reservation_id,document_revision,policy_revision FROM ap_exception_requests;
DO $test$
DECLARE m uuid:=md5('invoice')::uuid;
BEGIN
 IF has_table_privilege('authenticated','ap_settlement_clearances','INSERT') THEN RAISE EXCEPTION 'Direct clearance'; END IF;
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid() WHERE id=md5('advance')::uuid;
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid() WHERE id=m;
 RAISE EXCEPTION 'Request alone released hold';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO ap_settlement_clearances(reservation_id,decision_id,reviewer,decided_at,milestone_amount,review_result)
 SELECT reservation_id,gen_random_uuid(),gen_random_uuid(),clock_timestamp(),10,review_result FROM ap_exception_requests;
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid() WHERE id=m;
 RAISE EXCEPTION 'Unlinked exception accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET exception_request_id=(SELECT id FROM ap_exception_requests),reviewer=auth.uid();
 BEGIN
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid() WHERE id=m;
 RAISE EXCEPTION 'Self-approval accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET reviewer=gen_random_uuid();
 UPDATE payment_milestones SET status='APPROVED',approved_at=now(),approved_by=auth.uid() WHERE id=m;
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
 UPDATE ap_settlement_clearances SET revoked_at=clock_timestamp();
 BEGIN
 UPDATE payment_milestones SET status='PAID' WHERE id=m;
 RAISE EXCEPTION 'Revoked authority accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE ap_settlement_clearances SET revoked_at=null;
 UPDATE payment_milestones SET status='PAID' WHERE id=m;
 IF (SELECT status FROM payment_milestones WHERE id=m)<>'PAID' OR
    (SELECT status FROM payment_milestones WHERE id=md5('advance')::uuid)<>'APPROVED'
 THEN RAISE EXCEPTION 'Settlement or standalone advance failed'; END IF;
END $test$;
