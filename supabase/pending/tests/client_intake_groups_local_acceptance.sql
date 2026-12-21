\set ON_ERROR_STOP on
-- Disposable local fixture only.
\ir client_requirement_intake_local_fixture.sql
\ir ../20261005_client_requirement_intake.sql
\ir ../20261222_sales_intake_groups.sql
\ir ../20261224_client_intake_groups.sql
insert into public.sales_intake_revisions(base_revision,group_ids,rationale,author_id,reviewer_id,reviewed_at,published_at)
values (0,array[2,6],'private reason',gen_random_uuid(),gen_random_uuid(),now(),now()),
       (1,array[3],'private draft',gen_random_uuid(),null,null,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  opp uuid := '00000000-0000-4000-8000-000000000020';
  customer uuid := '00000000-0000-4000-8000-000000000010';
begin
  if public.client_intake_groups(opp,customer) is distinct from '{"revision":1,"groups":[2,6]}'::jsonb
    then raise exception 'Wrong published revision or private fields exposed'; end if;
  begin
    perform public.client_intake_groups(opp,gen_random_uuid());
    raise exception 'Incorrect customer accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.client_intake_groups(gen_random_uuid(),customer);
    raise exception 'Incorrect opportunity accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.external_portal_access set invitation_revoked_at=now();
set role authenticated;
do $$
begin
  perform public.client_intake_groups('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000010');
  raise exception 'Revoked scope accepted';
exception when insufficient_privilege then null;
end $$;
