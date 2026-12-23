-- Fixture already has verified invoice B, exception request and bound draft.
create or replace function auth.uid() returns uuid language sql as $$ select md5(coalesce(nullif(current_setting('test.actor',true),''),'user'))::uuid $$;
do $$
declare r uuid; a uuid:=md5('assignment')::uuid; p uuid:=md5('matrix')::uuid; m uuid:=md5('invoice')::uuid;
begin
 select reservation_id into strict r from ap_matrix_source;
 begin
 insert into ap_review_assignments(id,reservation_id,matrix_revision,assigned_to,assigned_at,expires_at,ceiling,currency,expected)
 select md5('assignment')::uuid,reservation_id,md5('matrix')::uuid,auth.uid(),now()-interval '1 second',
 now()+interval '1 day',10,'INR',snapshot from ap_matrix_source;

 if exists(select from current_ap_assignment(r)) then raise exception 'Self review';end if;
 raise exception 'rollback' using errcode='P0004';exception when sqlstate 'P0004' then null;end;
 perform set_config('test.actor','reviewer',true);
 begin
 insert into ap_review_assignments(id,reservation_id,matrix_revision,assigned_to,assigned_at,expires_at,ceiling,currency,expected)
 select md5('assignment')::uuid,reservation_id,md5('matrix')::uuid,md5('reviewer')::uuid,now()-interval '1 second',
 now()+interval '1 day',9,'INR',snapshot from ap_matrix_source;

 perform clear_ap_assignment(r,a,p);raise exception 'Amount';exception when check_violation then null;end;
 perform set_config('test.actor','user',true);
 insert into ap_review_assignments(id,reservation_id,matrix_revision,assigned_to,assigned_at,expires_at,ceiling,currency,expected)
 select md5('assignment')::uuid,reservation_id,md5('matrix')::uuid,md5('reviewer')::uuid,now()-interval '1 second',
 now()+interval '1 day',10,'INR',snapshot from ap_matrix_source;

 if has_table_privilege('authenticated','ap_review_assignments','insert') or has_table_privilege('authenticated','ap_matrix_source','select') then raise exception 'Access';end if;
 begin perform clear_ap_assignment(r,a,p);raise exception 'Unassigned';exception when insufficient_privilege then null;end;
 begin update ap_review_assignments set ceiling=1000;raise exception 'Modified approved ceiling';exception when check_violation then null;end;
 perform set_config('test.actor','reviewer',true);
 begin update ap_review_assignments set revoked_at=clock_timestamp();
 perform clear_ap_assignment(r,a,p);raise exception 'Revoked assignment';exception when insufficient_privilege then null;end;
 begin perform clear_ap_assignment(r,a,gen_random_uuid());raise exception 'Revision';exception when check_violation then null;end;
 begin update ap_verified_line_snapshot set tax=tax+1;
 perform clear_ap_assignment(r,a,p);raise exception 'Stale evidence';exception when check_violation then null;end;
 set local role authenticated;
 if clear_ap_assignment(r,a,p)<>a then raise exception 'Clearance';end if;
 begin perform clear_ap_assignment(r,a,p);raise exception 'Replay';exception when check_violation then null;end;
 reset role;
 if exists(select from payment_milestones where status<>'DRAFT') then raise exception 'Implicit payment approval';end if;
 perform set_config('test.actor','approver',true);
 update payment_milestones set status='APPROVED',approved_by=auth.uid(),approved_at=clock_timestamp() where id=m;
 begin update ap_review_assignments set revoked_at=clock_timestamp();
 update payment_milestones set status='PAID',approval_notes='Payment reference: E1' where id=m;
 raise exception 'Revoked';exception when check_violation then null;end;
 update payment_milestones set status='PAID',approval_notes='Payment reference: E1' where id=m;
 if (select count(*) from ap_milestone_history)<>2 then raise exception 'History';end if;
end $$;
