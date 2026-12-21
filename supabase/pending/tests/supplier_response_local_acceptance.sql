-- Empty disposable cluster only
CREATE ROLE authenticated;
CREATE ROLE anon;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT '00000000-0000-4000-8000-000000000001'::uuid$$;
CREATE FUNCTION has_permission(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT current_setting('test.permission')=$2$$;
CREATE FUNCTION can_purchase(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE FUNCTION phase6_can_quality(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE TABLE supplier_ncrs(id uuid PRIMARY KEY,vendor_id uuid,updated_at timestamptz,status text,verified_at timestamptz,verified_by uuid,root_cause text,corrective_action text);
ALTER TABLE supplier_ncrs ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON supplier_ncrs TO authenticated;
CREATE POLICY visible ON supplier_ncrs FOR SELECT USING(current_setting('test.visible')='yes');
INSERT INTO supplier_ncrs SELECT gen_random_uuid(),gen_random_uuid(),now(),'OPEN',null,null,null,null;
\ir ../20261226_supplier_response.sql
SET ROLE authenticated;
SET test.visible='yes';
SET test.permission='quality.edit';
DO $$
DECLARE n supplier_ncrs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT n FROM supplier_ncrs;
 BEGIN
 PERFORM record_supplier_response(n.id,n.vendor_id,n.updated_at,'ref','hold','cause','action');
 RAISE EXCEPTION 'Wrong department accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET test.permission='procurement.edit';
 BEGIN
 PERFORM record_supplier_response(n.id,n.vendor_id,n.updated_at-interval '1 day','ref','hold','cause','action');
 RAISE EXCEPTION 'Stale revision accepted';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM record_supplier_response(n.id,n.vendor_id,n.updated_at,'ref','hold','cause','action');
 IF NOT EXISTS(SELECT FROM supplier_ncrs WHERE root_cause='cause' AND corrective_action='action' AND verified_at IS NULL AND status='OPEN')
 OR NOT EXISTS(SELECT FROM supplier_response_evidence WHERE evidence_ref='ref' AND containment='hold' AND recorded_by IS NOT NULL)
 THEN RAISE EXCEPTION 'Response evidence missing'; END IF;
 SELECT * INTO STRICT n FROM supplier_ncrs;
 BEGIN
 PERFORM record_supplier_response(n.id,n.vendor_id,n.updated_at,'ref','hold','overwrite','action');
 RAISE EXCEPTION 'Overwrite accepted';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 SET test.visible='no';
 IF EXISTS(SELECT FROM supplier_response_evidence) THEN RAISE EXCEPTION 'Hidden NCR visible'; END IF;
END $$;
