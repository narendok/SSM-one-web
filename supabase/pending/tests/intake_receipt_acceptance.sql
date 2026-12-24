\set ON_ERROR_STOP on
\ir client_requirement_intake_local_fixture.sql
\ir ../20261005_client_requirement_intake.sql
\ir ../20261111_verify_external_intake_receipt.sql
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE c uuid:='00000000-0000-4000-8000-000000000010'; o uuid:='00000000-0000-4000-8000-000000000020';
 b jsonb:='{"description":"Manual","guidedParameters":[{"id":"INT-0012","value":"South"}],"intakePolicy":{"revision":2,"groups":[1,7]}}';
 k uuid:=gen_random_uuid(); r uuid;
BEGIN
 r:=public.submit_external_customer_requirement(o,c,'Pilot',null,b,k);
 IF r IS NULL OR public.submit_external_customer_requirement(o,c,'Pilot',null,b,k) IS DISTINCT FROM r THEN RAISE EXCEPTION 'Retry mismatch'; END IF;
 IF public.verify_external_intake_receipt(o,c,'Pilot',null,b,k,r) IS DISTINCT FROM r THEN RAISE EXCEPTION 'Missing receipt'; END IF;
 IF public.verify_external_intake_receipt(o,c,'Pilot',null,b-'guidedParameters',k,r) IS NOT NULL OR
 public.verify_external_intake_receipt(o,c,'Pilot',null,b,gen_random_uuid(),r) IS NOT NULL THEN RAISE EXCEPTION 'False confirmation'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 IF public.verify_external_intake_receipt(o,c,'Pilot',null,b,k,r) IS NOT NULL THEN RAISE EXCEPTION 'Contact leak'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.customer_requirements WHERE title='Pilot')<>1 THEN RAISE EXCEPTION 'Duplicate'; END IF;
END $$;
