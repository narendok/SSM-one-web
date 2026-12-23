create role anon;
create role authenticated;
create role service_role;
create table purchase_requests(id uuid primary key,project_id uuid,status text);
create table vendors(id uuid primary key,is_active boolean,supplier_status text);
create table rfqs(id uuid primary key default gen_random_uuid(),rfq_number text,purchase_request_id uuid,project_id uuid,response_due_date date,terms text,created_by uuid,status text default 'DRAFT');
create table rfq_vendors(rfq_id uuid,vendor_id uuid,status text default 'INVITED');
create table quotations(id uuid primary key default gen_random_uuid(),quotation_number text,rfq_id uuid,vendor_id uuid,currency text,quoted_at date,valid_until date,lead_time_days int,payment_terms text,status text,created_by uuid);
create table quotation_items(quotation_id uuid,component_id uuid,mpn text,description text,quantity numeric,unit_price numeric,moq numeric,lead_time_days int,notes text);
create function can_purchase(uuid) returns boolean language sql as 'select true';
create function has_permission(uuid,text) returns boolean language sql as 'select $1::text like ''a%''';
create function next_business_number(text,text,text) returns text language sql as 'select $1||gen_random_uuid()::text';
-- APPLY CONTRACT HERE
do $$
declare a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; k uuid:=gen_random_uuid(); v uuid:=gen_random_uuid();
pr uuid:=gen_random_uuid(); proj uuid:=gen_random_uuid(); r uuid; q uuid; payload jsonb;
begin
 if has_function_privilege('authenticated','public.save_supplier_sourcing(uuid,uuid,text,jsonb)','execute') then raise exception 'Direct grant';end if;
 insert into purchase_requests values(pr,proj,'APPROVED');
 insert into vendors values(v,true,'APPROVED');
 payload:=jsonb_build_object('_vendor_ids',jsonb_build_array(v),'_purchase_request_id',pr,'_project_id',proj);
 begin perform save_supplier_sourcing('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',k,'RFQ',payload);raise exception 'Unauthorized actor';exception when raise_exception then if sqlerrm<>'Purchase access required' then raise;end if;end;
 r:=save_supplier_sourcing(a,k,'RFQ',payload);
 if save_supplier_sourcing(a,k,'RFQ',payload)<>r then raise exception 'Duplicate RFQ';end if;
 begin perform save_supplier_sourcing(a,k,'RFQ',payload||'{"_terms":"changed"}');raise exception 'Replay mismatch';exception when raise_exception then if sqlerrm<>'Check the previous save before editing' then raise;end if;end;
 k:=gen_random_uuid();
 payload:=jsonb_build_object('_rfq_id',r,'_vendor_id',v,'_currency','USD','_items','[{"mpn":"A","quantity":2,"unit_price":1.23},{"description":"Box","quantity":0,"unit_price":0}]'::jsonb);
 begin perform save_supplier_sourcing(a,k,'QUOTE',payload);raise exception 'Invalid quote';exception when raise_exception then if sqlerrm<>'Invalid quote line' then raise;end if;end;
 if exists(select from quotations) or exists(select from quotation_items) then raise exception 'Partial write';end if;
 payload:=jsonb_set(payload,'{_items,1,quantity}','1');
 update rfq_vendors set status='REVOKED';
 begin perform save_supplier_sourcing(a,k,'QUOTE',payload);raise exception 'Invalid invitation';exception when raise_exception then if sqlerrm<>'Recheck RFQ invitation' then raise;end if;end;
 update rfq_vendors set status='INVITED';
 q:=save_supplier_sourcing(a,k,'QUOTE',payload);
 if save_supplier_sourcing(a,k,'QUOTE',payload)<>q or (select count(*) from quotation_items)<>2 or
 not exists(select from quotations where id=q and created_by=a and vendor_id=v and rfq_id=r and currency='USD' and status='NEEDS_REVIEW')
 then raise exception 'Quote not confirmed';end if;
end $$;
