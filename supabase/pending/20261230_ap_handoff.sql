-- Pending after IQC and AP reservations. New acceptances only; reconcile legacy allocations before rollout.
begin;
create table public.ap_iqc_handoffs (
 inspection_id uuid primary key references public.incoming_inspections(id),
 accepted_at timestamptz not null, reviewer uuid not null,
 po_id uuid not null references public.purchase_orders(id),
 line_id uuid not null references public.purchase_order_items(id),
 grn_id uuid not null references public.goods_receipt_notes(id),
 item_id uuid unique not null references public.goods_receipt_items(id),
 vendor_id uuid not null, component_id uuid not null, accepted_units bigint not null check(accepted_units>0),
 foreign key(inspection_id,accepted_at) references public.iqc_decisions(inspection_id,decided_at)
);
alter table public.ap_iqc_handoffs enable row level security;
revoke all on public.ap_iqc_handoffs from public,anon,authenticated,service_role;
grant select on public.ap_iqc_handoffs to authenticated;
create policy finance_handoff_read on public.ap_iqc_handoffs for select to authenticated using (
 public.has_permission(auth.uid(),'finance.view') and exists (
 select from public.incoming_inspections q where q.id=inspection_id and q.grn_item_id=item_id
 and q.grn_id=ap_iqc_handoffs.grn_id and q.vendor_id=ap_iqc_handoffs.vendor_id)
 and exists(select from public.purchase_orders p where p.id=po_id and p.vendor_id=ap_iqc_handoffs.vendor_id));

create function public.capture_ap_iqc_handoff() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if not exists(select from public.iqc_decisions d where d.inspection_id=new.id and d.decided_at=new.disposition_at
    and d.reviewer=new.disposition_by and d.outcome='ACCEPTED') then return null;end if;
 insert into public.ap_iqc_handoffs
 select new.id,new.disposition_at,new.disposition_by,p.id,l.id,g.id,r.id,new.vendor_id,r.component_id,r.quantity_received
 from public.goods_receipt_items r join public.goods_receipt_notes g on g.id=r.grn_id
 join public.purchase_orders p on p.id=g.po_id and p.vendor_id=new.vendor_id
 join public.purchase_order_items l on l.id=r.po_item_id and l.po_id=p.id and l.component_id=r.component_id
 where r.id=new.grn_item_id and g.id=new.grn_id and r.quality_status='AVAILABLE';
 if not found then raise exception 'Reconcile acceptance source';end if;
 return null;
end $$;
revoke all on function public.capture_ap_iqc_handoff() from public,anon,authenticated;
create trigger capture_ap_handoff after update of status on public.incoming_inspections
 for each row when (new.status='ACCEPTED' and old.status is distinct from new.status)
 execute function public.capture_ap_iqc_handoff();

create function public.pending_ap_receipts(p_offset integer default 0)
returns table(po_id uuid,po_number text,grn_id uuid,grn_number text,item_id uuid,mpn text,lot_number text,
 accepted_at timestamptz,accepted_units bigint,remaining bigint)
language plpgsql stable security invoker set search_path=pg_catalog as $$
begin
 if auth.uid() is null or not coalesce(public.has_permission(auth.uid(),'finance.view')
   and (public.can_inward(auth.uid()) or public.phase6_can_quality(auth.uid())),false) then raise insufficient_privilege;end if;
 if p_offset is null or p_offset<0 then raise exception 'Invalid page';end if;
 return query
 with candidates as (
 select h.*,p.po_number,g.grn_number,l.mpn,r.lot_number,
   least(h.accepted_units-used.item_units,l.quantity_ordered-used.line_units)::bigint units_left
 from public.ap_iqc_handoffs h
 join public.purchase_orders p on p.id=h.po_id and p.vendor_id=h.vendor_id
 join public.purchase_order_items l on l.id=h.line_id and l.po_id=p.id and l.component_id=h.component_id
 join public.goods_receipt_notes g on g.id=h.grn_id and g.po_id=p.id
 join public.goods_receipt_items r on r.id=h.item_id and r.grn_id=g.id and r.po_item_id=l.id and r.component_id=h.component_id
 join public.incoming_inspections q on q.id=h.inspection_id and q.grn_item_id=r.id and q.status='ACCEPTED'
   and q.disposition_at=h.accepted_at and q.disposition_by=h.reviewer
 cross join lateral (
   select coalesce(sum(a.units),0) line_units,coalesce(sum(a.units) filter(where a.receipt_item_id=h.item_id),0) item_units
   from public.ap_receipt_reservations a where a.line_id=l.id
 ) used
 where p.status in ('PARTIALLY_RECEIVED','RECEIVED') and p.approved_at is not null and p.approved_by is not null
 and p.currency is not null and l.unit_cost>=0 and r.quantity_received=h.accepted_units and r.quality_status='AVAILABLE'
 )
 select c.po_id,c.po_number::text,c.grn_id,c.grn_number::text,c.item_id,c.mpn::text,c.lot_number::text,
 c.accepted_at,c.accepted_units,c.units_left from candidates c where c.units_left>0
 order by c.accepted_at,c.item_id limit 21 offset p_offset;
end $$;
revoke all on function public.pending_ap_receipts(integer) from public,anon;
grant execute on function public.pending_ap_receipts(integer) to authenticated;
commit;
