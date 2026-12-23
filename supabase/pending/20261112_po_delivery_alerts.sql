-- Pending. Validate recipient mappings, scheduler timezone and inbox unique index in TEST.
-- Approved scheduler example (database owner only):
-- SELECT cron.schedule('ssm-po-delivery','15 * * * *','SELECT public.notify_po_delivery()');
begin;
create table public.po_delivery_assignments(
 id bigint generated always as identity primary key,po_id uuid not null references public.purchase_orders(id),
 owner_id uuid not null,previous_owner uuid,changed_by uuid not null,changed_at timestamptz not null default now()
);
create index po_delivery_history on public.po_delivery_assignments(po_id,id desc);
alter table public.po_delivery_assignments enable row level security;
revoke all on public.po_delivery_assignments from public,anon,authenticated;
create function public.purchase_delivery_owner(p_order uuid,p_owner uuid default null,p_previous uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); current_owner uuid; choices jsonb;
begin
 if a is null or not coalesce(public.can_purchase(a) and public.has_permission(a,'procurement.edit')
 and public.has_permission(a,'procurement.view'),false) or not exists(
 select 1 from public.departments d where d.is_active and d.code in ('PROC','PUR') and d.department_lead_user_id=a)
 then raise exception 'Purchase lead required';end if;
 select created_by into strict current_owner from public.purchase_orders where id=p_order and status in ('SENT','PARTIALLY_RECEIVED','DRAFT') for update;
 current_owner:=coalesce((select owner_id from public.po_delivery_assignments where po_id=p_order order by id desc limit 1),current_owner);
 select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',coalesce(display_name,employee_code,'Buyer'),'code',employee_code) order by display_name,user_id),'[]'::jsonb)
 into choices from public.employees e where e.user_id is not null and e.employment_status='ACTIVE'
 and public.can_purchase(e.user_id) and public.has_permission(e.user_id,'procurement.view') and public.has_permission(e.user_id,'procurement.edit');
 if p_owner is not null then
 if current_owner is distinct from p_previous or not (choices @> jsonb_build_array(jsonb_build_object('id',p_owner)))
 then raise exception 'Owner changed or ineligible';end if;
 if p_owner is distinct from current_owner then
 insert into public.po_delivery_assignments(po_id,owner_id,previous_owner,changed_by) values(p_order,p_owner,current_owner,a);
 current_owner:=p_owner;
 end if;
 end if;
 return jsonb_build_object('owner',current_owner,'choices',choices);
end $$;
revoke all on function public.purchase_delivery_owner(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.purchase_delivery_owner(uuid,uuid,uuid) to authenticated;
create function public.notify_po_delivery(
 p_before integer default 2, p_after integer default 1, p_timezone text default 'Asia/Kolkata'
) returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare today date; inserted integer;
begin
 if p_before is null or p_before<0 or p_after is null or p_after<1 or p_timezone is null
 then raise exception 'Invalid delivery reminder settings';end if;
 today:=(statement_timestamp() at time zone p_timezone)::date;
 with eligible as (
  select o.id,o.po_number,o.expected_delivery_date as due,o.project_id,
   coalesce((select owner_id from public.po_delivery_assignments where po_id=o.id order by id desc limit 1),o.created_by) as buyer,
   o.expected_delivery_date<=today-p_after as late
  from public.purchase_orders o
  where o.status in ('SENT','PARTIALLY_RECEIVED')
   and (o.expected_delivery_date between today and today+p_before or o.expected_delivery_date<=today-p_after)
   and exists(select 1 from public.purchase_order_items i where i.po_id=o.id and not i.short_closed
    and i.quantity_ordered>i.quantity_received+coalesce(i.quantity_rejected,0))
 ), recipients as (
  select o.*,r.recipient, 'po-delivery:'||o.id::text||':'||to_char(o.due,'YYYYMMDD')||
    case when o.late then ':late' else ':due' end as event_key
  from eligible o cross join lateral (
   select o.buyer as recipient where not o.late
   union select d.department_lead_user_id from public.departments d
     where o.late and d.is_active and d.code in ('PROC','PUR')
   union select e.user_id from public.projects p join public.employees e on e.id=p.project_manager_employee_id
     where o.late and p.id=o.project_id and e.employment_status='ACTIVE'
  ) r
  where exists(select 1 from public.employees e where e.user_id=r.recipient and e.employment_status='ACTIVE')
   and public.can_purchase(r.recipient) and public.has_permission(r.recipient,'procurement.view')
 ), due_events as (
   select r.* from recipients r where not exists(select 1 from public.notifications n
    where n.user_id=r.recipient and n.event_key=r.event_key)
   order by r.due,r.id,r.recipient limit 250
 )
 insert into public.notifications(user_id,category,title,body,target_url,target_entity_type,target_entity_id,event_key)
 select recipient,'SYSTEM',case when late then 'Purchase delivery overdue' else 'Purchase delivery due' end,
 po_number||' · Expected '||to_char(due,'YYYY-MM-DD')||'. Review outstanding lines and confirm the supplier schedule.',
 '/procurement/orders?order='||id::text,'purchase_order',id,event_key from due_events
 on conflict (user_id,event_key) where event_key is not null do nothing;
 get diagnostics inserted=row_count;
 return inserted;
end $$;
revoke all on function public.notify_po_delivery(integer,integer,text) from public,anon,authenticated;
commit;
