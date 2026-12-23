alter table purchase_orders add column approved_at timestamptz,add column approved_by uuid,
 add column sent_at timestamptz,add column sent_by uuid,add column sent_to text;
grant select on purchase_orders to authenticated;
-- APPLY CONTRACT HERE
do $$ begin
 begin update purchase_orders set status='SENT';raise exception 'early send';
 exception when raise_exception then if sqlerrm<>'Purchase lead release required' then raise;end if;end;
 begin update purchase_orders set approved_at=now(),approved_by=auth.uid();raise exception 'self release';
 exception when raise_exception then if sqlerrm<>'Purchase lead release required' then raise;end if;end;
end $$;
set role authenticated;
do $$ begin
 begin perform release_supplier_order((select id from purchase_orders),current_date+10,23);raise exception 'finance released';
 exception when raise_exception then if sqlerrm<>'Purchase lead required' then raise;end if;end;
end $$;
set test.uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$ begin
 begin perform release_supplier_order((select id from purchase_orders),current_date+10,24);raise exception 'stale amount';
 exception when no_data_found then null;end;
 perform release_supplier_order((select id from purchase_orders),current_date+10,23);
 if not exists(select 1 from purchase_orders where approved_by=auth.uid() and approved_at is not null and status='DRAFT' and sent_at is null)
 then raise exception 'Release must not indicate dispatch';end if;
end $$;
reset role;
do $$ begin
 begin update purchase_orders set approved_by=null;raise exception 'release erased';
 exception when raise_exception then if sqlerrm<>'Release metadata is locked' then raise;end if;end;
 update purchase_orders set status='SENT',sent_at=now();
end $$;
-- Simulate creating the first draft after activation, in a rolled-back fixture.
begin;
delete from supplier_order_releases;
delete from supplier_quote_orders;
delete from purchase_order_items;
delete from purchase_orders;
set role authenticated;
select draft_supplier_order((select id from quotations),current_date+10,3);
do $$ begin
 if not exists(select 1 from purchase_orders where quote_release_required and approved_at is null and status='DRAFT') then
 raise exception 'New order bypassed release'; end if;
end $$;
reset role;
rollback;
