-- Bind an existing exact MPN or create a reviewable inventory part atomically.
begin;
-- Commercial terms stay immutable. An unlinked MPN can acquire one audited inventory identity.
create table public.po_component_bindings(
 item_id uuid primary key references public.purchase_order_items(id),
 component_id uuid not null references public.components(id),
 linked_by uuid not null,linked_at timestamptz not null default now()
);
alter table public.po_component_bindings enable row level security;
revoke all on public.po_component_bindings from public,anon,authenticated;
create or replace function public.protect_quoted_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='purchase_orders' then
  if exists(select 1 from public.supplier_quote_orders where po_id=old.id)
  and row(new.po_number,new.vendor_id,new.tax_amount,new.total_amount,new.currency,new.source_request_id,new.project_id,new.original_delivery_date,new.notes)
  is distinct from row(old.po_number,old.vendor_id,old.tax_amount,old.total_amount,old.currency,old.source_request_id,old.project_id,old.original_delivery_date,old.notes)
  then raise exception 'Approved order terms locked'; end if;
 else
  if tg_op='UPDATE' and old.component_id is null and new.component_id is not null
    and row(new.id,new.po_id,new.mpn,new.description,new.quantity_ordered,new.unit_cost,new.quantity_received,new.quantity_rejected,new.short_closed)
       is not distinct from row(old.id,old.po_id,old.mpn,old.description,old.quantity_ordered,old.unit_cost,old.quantity_received,old.quantity_rejected,old.short_closed)
    and exists(select 1 from public.po_component_bindings where item_id=old.id and component_id=new.component_id and linked_by=auth.uid())
  then return new;end if;
  if exists(select 1 from public.supplier_quote_orders where po_id in (old.po_id,new.po_id))
  and (tg_op<>'UPDATE' or row(new.id,new.po_id,new.component_id,new.mpn,new.description,new.quantity_ordered,new.unit_cost)
  is distinct from row(old.id,old.po_id,old.component_id,old.mpn,old.description,old.quantity_ordered,old.unit_cost))
  then raise exception 'Approved order lines locked'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

create function public.bind_inward_component(p_item uuid,p_mpn text,p_existing uuid default null,
 p_name text default null,p_manufacturer text default null,p_category uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); l public.purchase_order_items%rowtype; part uuid; cat uuid;
begin
 if actor is null or not coalesce(public.can_inward(actor) and public.has_permission(actor,'inventory.manage'),false)
 then raise exception 'Inventory permission required';end if;
 perform 1 from public.purchase_orders where id=(select po_id from public.purchase_order_items where id=p_item)
 and status in ('SENT','PARTIALLY_RECEIVED') for update;
 if not found then raise exception 'Order not open for receiving';end if;
 select * into strict l from public.purchase_order_items where id=p_item and mpn=p_mpn
 and nullif(btrim(mpn),'') is not null and not short_closed
 and quantity_received+coalesce(quantity_rejected,0)<quantity_ordered for update;
 if l.component_id is not null then
   if exists(select 1 from public.po_component_bindings where item_id=l.id and component_id=l.component_id
   and linked_by=actor and (p_existing is null or p_existing=l.component_id)) then return l.component_id;end if;
   raise exception 'Part already assigned';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(btrim(l.mpn),0));
 if p_existing is not null then
   select id into strict part from public.components where id=p_existing and btrim(part_number)=btrim(l.mpn) for share;
 else
   if exists(select 1 from public.components where btrim(part_number)=btrim(l.mpn))
   then raise exception 'Select existing inventory part';end if;
   select id into strict cat from public.categories where id=p_category or (p_category is null and lower(slug)='uncategorized');
   insert into public.components(category_id,name,part_number,manufacturer,value,cost,low_stock_threshold,needs_review)
    values(cat,coalesce(nullif(btrim(p_name),''),l.mpn),l.mpn,p_manufacturer,coalesce(nullif(btrim(p_name),''),l.mpn),l.unit_cost,0,true)
    returning id into part;
 end if;
 insert into public.po_component_bindings(item_id,component_id,linked_by) values(l.id,part,actor);
 update public.purchase_order_items set component_id=part where id=l.id and component_id is null;
 if not found then raise exception 'Inventory link changed';end if;
 return part;
end $$;
revoke all on function public.bind_inward_component(uuid,text,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.bind_inward_component(uuid,text,uuid,text,text,uuid) to authenticated;
commit;
