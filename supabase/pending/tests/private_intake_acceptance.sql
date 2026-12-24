\set ON_ERROR_STOP on
\ir client_requirement_intake_local_fixture.sql
\ir ../20261005_client_requirement_intake.sql
\ir ../20261110_private_intake_draft.sql
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE c uuid:='00000000-0000-4000-8000-000000000010'; o uuid:='00000000-0000-4000-8000-000000000020'; b jsonb:='{"title":"Pilot"}'; r jsonb;
BEGIN
 r:=public.private_intake_draft(c,o,0,b);
 IF r IS DISTINCT FROM public.private_intake_draft(c,o) OR r IS DISTINCT FROM public.private_intake_draft(c,o,0,b) OR r->'body' IS DISTINCT FROM b THEN RAISE EXCEPTION 'Read or retry mismatch'; END IF;
 BEGIN PERFORM public.private_intake_draft(c,o,0,'{}'); RAISE EXCEPTION 'Stale write'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM * FROM public.external_intake_drafts; RAISE EXCEPTION 'Direct access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
 IF public.private_intake_draft(c,o)->>'revision' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'Contact leak'; END IF;
END $$;
RESET ROLE;
UPDATE public.external_portal_access SET invitation_revoked_at=now();
SET ROLE authenticated;
DO $$ BEGIN
 PERFORM public.private_intake_draft('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000020');
 RAISE EXCEPTION 'Revoked read' USING ERRCODE='XX000';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Inactive%' THEN RAISE; END IF; END $$;
