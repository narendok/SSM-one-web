-- Disposable PostgreSQL fixture
create schema auth;
create function auth.uid() returns uuid language sql as 'select current_setting(''test.uid'')::uuid';
set test.uid='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
create role authenticated;
create role anon;
create table purchase_orders(id uuid primary key, po_number text,expected_delivery_date date,project_id uuid,created_by uuid,status text);
create table purchase_order_items(po_id uuid,short_closed bool,quantity_ordered int,quantity_received int,quantity_rejected int);
create table projects(id uuid, project_manager_employee_id uuid);
create table employees(id uuid,user_id uuid,employment_status text,display_name text,employee_code text);
create table departments(code text,is_active bool,department_lead_user_id uuid);
create table notifications(user_id uuid,category text,title text,body text,target_url text,target_entity_type text,target_entity_id uuid,event_key text);
create unique index once_per_user on notifications(user_id,event_key) where event_key is not null;
create function public.can_purchase(uuid) returns boolean language sql as 'select true';
create function public.has_permission(uuid,text) returns boolean language sql as 'select $1::text not like ''f%''';
-- APPLY CONTRACT HERE
do $$
declare
 today date:=(now() at time zone 'Asia/Kolkata')::date;
 buyer uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 lead_id uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 pm uuid:='cccccccc-cccc-cccc-cccc-cccccccccccc';
 denied uuid:='ffffffff-ffff-ffff-ffff-ffffffffffff';
 p uuid:=gen_random_uuid();o uuid:=gen_random_uuid();
begin
 if has_function_privilege('authenticated','public.notify_po_delivery(integer,integer,text)','execute') then raise exception 'scheduler exposed';end if;
 insert into employees select id,id,'ACTIVE' from unnest(array[buyer,lead_id,pm,denied])id;
 insert into departments values('PROC',true,lead_id),('PUR',true,lead_id),('PROC',true,denied);
 insert into projects values(p,pm);
 insert into purchase_orders values(o,'PO-1',today+3,p,buyer,'SENT');
 insert into purchase_order_items values(o,false,10,2,3),(o,false,2,0,0);
 if notify_po_delivery()<>0 then raise exception 'too early';end if;
 update purchase_orders set expected_delivery_date=today+2;
 if notify_po_delivery()<>1 then raise exception 'wrong event count';end if; if not exists(select 1 from notifications where user_id=buyer and target_url='/procurement/orders?order='||o::text) then raise exception 'buyer missed';end if;
 if notify_po_delivery()<>0 then raise exception 'duplicate';end if;
 perform purchase_delivery_owner(o,pm,buyer);
 if not exists(select 1 from po_delivery_assignments where owner_id=pm and previous_owner=buyer and changed_by=lead_id) then raise exception 'assignment history';end if;
 begin perform purchase_delivery_owner(o,buyer,buyer);raise exception 'stale assignment';
 exception when raise_exception then if sqlerrm<>'Owner changed or ineligible' then raise;end if;end;
 begin perform purchase_delivery_owner(o,denied,pm);raise exception 'unauthorized owner';
 exception when raise_exception then if sqlerrm<>'Owner changed or ineligible' then raise;end if;end;
 update purchase_orders set expected_delivery_date=today+1;
 if notify_po_delivery()<>1 then raise exception 'wrong event count';end if; if not exists(select 1 from notifications where user_id=pm) then raise exception 'revised date';end if;
 update purchase_orders set expected_delivery_date=today-1,status='PARTIALLY_RECEIVED';
 if notify_po_delivery(2,2)<>0 then raise exception 'early escalation';end if;
 if notify_po_delivery()<>2 then raise exception 'wrong event count';end if; if (select count(*) from notifications where user_id in (lead_id,pm) and event_key like '%:late')<>2 then raise exception 'escalation';end if;
 update purchase_orders set expected_delivery_date=today-2;
 update purchase_order_items set short_closed=true;
 if notify_po_delivery()<>0 then raise exception 'closed lines';end if;
 update purchase_order_items set short_closed=false,quantity_received=quantity_ordered-quantity_rejected;
 if notify_po_delivery()<>0 then raise exception 'settled lines';end if;
 update purchase_order_items set quantity_received=0;
 update purchase_orders set status='RECEIVED';
 if notify_po_delivery()<>0 then raise exception 'received';end if;
 update purchase_orders set status='SENT';
 update employees set employment_status='EXITED' where user_id=pm;
 if notify_po_delivery()<>1 then raise exception 'inactive PM';end if;
end $$;
