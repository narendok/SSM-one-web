-- Disposable after quote_release.sql
update purchase_orders set status='DRAFT',sent_at=null;
-- APPLY CONTRACT HERE
do $$
declare
 a uuid:=auth.uid(); p uuid:=(select id from purchase_orders); att uuid; addr text:='vendor@example.invalid';
begin
 if has_function_privilege('authenticated','public.record_purchase_dispatch(uuid,uuid,text,timestamptz,text,uuid)','execute')
 then raise exception 'Direct access';end if;
 att:=record_purchase_dispatch(a,p,addr,null,'RESERVE');
 begin perform record_purchase_dispatch(a,p,addr,null,'RESERVE');raise exception 'duplicate';exception when unique_violation then null;end;
 begin perform record_purchase_dispatch(a,p,addr,null,'MANUAL');raise exception 'manual bypass';exception when unique_violation then null;end;
 begin perform record_purchase_dispatch(a,p,'other',null,'ACCEPTED',att);raise exception 'wrong recipient';exception when no_data_found then null;end;
 perform record_purchase_dispatch(a,p,addr,null,'REFUSED',att);
 if exists(select 1 from purchase_orders where sent_at is not null) then raise exception 'refusal marked sent';end if;
 att:=record_purchase_dispatch(a,p,addr,null,'RESERVE');
 perform record_purchase_dispatch(a,p,addr,null,'ACCEPTED',att);
 if not exists(select 1 from purchase_orders where sent_by=a and sent_to=addr and status='SENT') then raise exception 'missing dispatch';end if;
 begin perform record_purchase_dispatch(a,p,addr,null,'RESERVE');raise exception 'stale retry';
 exception when raise_exception then if sqlerrm<>'Order changed or not released' then raise;end if;end;
 update purchase_orders set status='PARTIALLY_RECEIVED';
 perform record_purchase_dispatch(a,p,addr,(select sent_at from purchase_orders),'MANUAL');
 if (select status from purchase_orders)<>'PARTIALLY_RECEIVED' then raise exception 'receipt regression';end if;
end $$;
do $$
declare p uuid:=(select id from purchase_orders); att uuid;
begin
 att:=record_purchase_dispatch(auth.uid(),p,'buyer@example.invalid',(select sent_at from purchase_orders),'RESERVE');
 begin perform review_purchase_dispatch(p,att,'ACCEPTED','test');raise exception 'premature resolution';
 exception when raise_exception then if sqlerrm<>'Check authority, attempt and provider reference' then raise;end if;end;
 update purchase_dispatch_attempts set created_at=now()-interval '20 minutes' where id=att;
end $$;
set role authenticated;
do $$
declare p uuid:=(select id from purchase_orders); att uuid:=(review_purchase_dispatch(p)->>'attempt')::uuid;
begin
 perform review_purchase_dispatch(p,att,'ACCEPTED','provider-123');
 if review_purchase_dispatch(p)->>'pending'<>'false' then raise exception 'still pending';end if;
end $$;
reset role;
-- A different user cannot clear an outstanding attempt, even after the wait.
do $$ declare p uuid:=(select id from purchase_orders);att uuid;
begin
 att:=record_purchase_dispatch(auth.uid(),p,'vendor@example.invalid',(select sent_at from purchase_orders),'RESERVE');
 update purchase_dispatch_attempts set created_at=now()-interval '16 minutes' where id=att;
end $$;
set test.uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab';
set role authenticated;
do $$ declare p uuid:=(select id from purchase_orders);att uuid:=(review_purchase_dispatch(p)->>'attempt')::uuid;
begin
 begin perform review_purchase_dispatch(p,att,'REFUSED','provider 234');raise exception 'non-lead resolved';
 exception when raise_exception then if sqlerrm<>'Check authority, attempt and provider reference' then raise;end if;end;
end $$;
set test.uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$ declare p uuid:=(select id from purchase_orders);att uuid:=(review_purchase_dispatch(p)->>'attempt')::uuid;
begin
 perform review_purchase_dispatch(p,att,'REFUSED','provider 234');
 if review_purchase_dispatch(p)->>'pending'<>'false' then raise exception 'still pending';end if;
end $$;
reset role;
