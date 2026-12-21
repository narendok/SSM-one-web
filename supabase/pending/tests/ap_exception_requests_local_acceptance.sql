-- Disposable database only. Inherit the invoice review fixtures.
\ir ap_line_review_local_acceptance.sql
\ir ../20261230_ap_exception_requests.sql
UPDATE incoming_inspections SET status='ACCEPTED' WHERE grn_item_id=md5('1')::uuid;
SET ROLE authenticated;
DO $test$
DECLARE line record; saved uuid;
BEGIN
 SELECT * INTO STRICT line FROM ap_line_review WHERE review_result='PRICE_AND_TAX_REVIEW';
 BEGIN
 PERFORM request_ap_exception(line.reservation_id,line.document_revision,line.policy_revision,line.review_result,'  ');
 RAISE EXCEPTION 'Missing reason accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM request_ap_exception(line.reservation_id,line.document_revision,gen_random_uuid(),line.review_result,'reason');
 RAISE EXCEPTION 'Stale policy accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 SET test.finance='no';
 BEGIN
 PERFORM request_ap_exception(line.reservation_id,line.document_revision,line.policy_revision,line.review_result,'reason');
 RAISE EXCEPTION 'Unauthorized request';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET test.finance='yes';
 saved:=request_ap_exception(line.reservation_id,line.document_revision,line.policy_revision,line.review_result,'reason');
 IF saved IS DISTINCT FROM request_ap_exception(line.reservation_id,line.document_revision,line.policy_revision,line.review_result,'reason')
 OR (SELECT count(*) FROM ap_exception_requests)<>1 OR NOT EXISTS(SELECT FROM ap_receipt_reservations WHERE id=line.reservation_id AND hold_reason='PRICE_REVIEW')
 THEN RAISE EXCEPTION 'Replay or hold failed'; END IF;
 BEGIN
 PERFORM request_ap_exception(line.reservation_id,line.document_revision,line.policy_revision,line.review_result,'replacement');
 RAISE EXCEPTION 'Changed reason accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $test$;
RESET ROLE;
UPDATE incoming_inspections SET status='HOLD';
SET ROLE authenticated;
DO $test$
DECLARE req record;
BEGIN
 SELECT * INTO STRICT req FROM ap_exception_requests;
 BEGIN
 PERFORM request_ap_exception(req.reservation_id,req.document_revision,req.policy_revision,req.review_result,req.reason);
 RAISE EXCEPTION 'Stale QA replay';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
RESET ROLE;
