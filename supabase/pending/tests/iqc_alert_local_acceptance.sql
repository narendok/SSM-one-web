-- Disposable empty PostgreSQL cluster only.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE TABLE departments(code text,is_active boolean,department_lead_user_id uuid);
CREATE TABLE employees(user_id uuid,employment_status text);
CREATE TABLE incoming_inspections(id uuid DEFAULT gen_random_uuid(),status text,created_at timestamptz);
CREATE TABLE notifications(user_id uuid,category text,title text,body text,target_url text,target_entity_type text,target_entity_id uuid,event_key text,is_read boolean DEFAULT false);
CREATE UNIQUE INDEX inbox_key ON notifications(user_id,event_key) WHERE event_key IS NOT NULL;
CREATE FUNCTION phase6_can_quality(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.qa')='yes'$$;
CREATE FUNCTION has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT $2='quality.view' AND current_setting('test.view')='yes'$$;
\ir ../20261227_iqc_alert.sql
DO $$
DECLARE lead_id uuid:=gen_random_uuid(); replacement uuid:=gen_random_uuid();
BEGIN
 IF has_function_privilege('authenticated','notify_overdue_iqc()','EXECUTE') OR has_function_privilege('anon','notify_overdue_iqc()','EXECUTE')
 THEN RAISE EXCEPTION 'Browser access'; END IF;
 SET test.qa='yes'; SET test.view='yes';
 INSERT INTO departments VALUES ('QA',true,lead_id),('QA',false,replacement),('PUR',true,replacement);
 INSERT INTO employees VALUES (lead_id,'SUSPENDED'),(replacement,'ACTIVE');
 INSERT INTO incoming_inspections(status,created_at)
 SELECT status,statement_timestamp()-age FROM (VALUES
 ('HOLD',interval '50 hours'),('PENDING',interval '49 hours'),('PENDING',interval '48 hours'),
 ('REJECTED',interval '60 hours'),('ACCEPTED',interval '60 hours')) t(status,age);
 IF notify_overdue_iqc()<>0 THEN RAISE EXCEPTION 'Ineligible recipient'; END IF;
 UPDATE employees SET employment_status='ACTIVE';
 SET test.view='no';
 IF notify_overdue_iqc()<>0 THEN RAISE EXCEPTION 'Missing permission'; END IF;
 SET test.view='yes'; SET test.qa='no';
 IF notify_overdue_iqc()<>0 THEN RAISE EXCEPTION 'Missing QA access'; END IF;
 SET test.qa='yes';
 IF notify_overdue_iqc()<>2 THEN RAISE EXCEPTION 'Incorrect overdue count'; END IF;
 UPDATE notifications SET is_read=true;
 IF notify_overdue_iqc()<>0 THEN RAISE EXCEPTION 'Duplicate delivery'; END IF;
 IF EXISTS(SELECT FROM notifications n JOIN incoming_inspections i ON i.id=n.target_entity_id
   WHERE n.user_id<>lead_id OR NOT n.is_read OR n.target_url<>'/quality/incoming?inspection='||i.id::text
   OR i.status NOT IN ('HOLD','PENDING') OR i.created_at>=statement_timestamp()-interval '48 hours')
 THEN RAISE EXCEPTION 'Invalid recipient, target or read state'; END IF;
 UPDATE departments SET department_lead_user_id=replacement WHERE code='QA';
 UPDATE incoming_inspections SET status='ACCEPTED' WHERE status='HOLD';
 IF notify_overdue_iqc()<>1 THEN RAISE EXCEPTION 'Lead change or disposition ignored'; END IF;
 INSERT INTO incoming_inspections(status,created_at) SELECT 'HOLD',now()-interval '3 days' FROM generate_series(1,102);
 IF notify_overdue_iqc()<>100 THEN RAISE EXCEPTION 'Batch cap'; END IF;
 IF notify_overdue_iqc()<>2 THEN RAISE EXCEPTION 'Batch starvation'; END IF;
END $$;
