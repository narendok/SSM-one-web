-- Pending after 20261225. Server passes only the authenticated reviewer.
begin;
create table public.iqc_decisions (
  inspection_id uuid references public.incoming_inspections(id),
  decided_at timestamptz not null, reviewer uuid not null, outcome text not null,
  findings text, inspected integer, defective integer,
  check ((inspected is null and defective is null) or
    (inspected is not null and defective is not null and inspected>0 and defective between 0 and inspected)),
  primary key(inspection_id,decided_at)
);
alter table public.iqc_decisions enable row level security;
revoke all on public.iqc_decisions from public,anon,authenticated,service_role;

create function public.record_iqc_disposition(p_actor uuid,p_id uuid,p_expected timestamptz,p_status text,p_findings text,
  p_inspected integer default null,p_defective integer default null)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare
  q public.incoming_inspections%rowtype;
  i public.goods_receipt_items%rowtype;
  lot public.inventory_lots%rowtype;
  decision_time timestamptz;
  note text := nullif(btrim(p_findings),'');
  bucket text;
begin
  if p_actor is null or not coalesce(public.phase6_can_quality(p_actor) and public.has_permission(p_actor,'quality.edit'),false)
    then raise insufficient_privilege; end if;
  if p_status is null or p_status not in ('HOLD','ACCEPTED','REJECTED') or length(note)>2000
    or (p_status='REJECTED' and coalesce(note,'') !~ '[^[:space:]]') then raise exception 'Invalid IQC decision'; end if;
  select * into strict q from public.incoming_inspections where id=p_id for update;
  if p_expected is null or q.updated_at is distinct from p_expected or q.status is null
    or q.status not in ('PENDING','HOLD','REINSPECTION_REQUIRED') then raise exception 'Refresh inspection' using errcode='P0004'; end if;
  select g.* into strict i from public.goods_receipt_items g
    join public.goods_receipt_notes r on r.id=g.grn_id and r.id=q.grn_id
    join public.purchase_orders p on p.id=r.po_id and p.vendor_id=q.vendor_id
    join public.purchase_order_items l on l.id=g.po_item_id and l.po_id=p.id and l.component_id=g.component_id
    where g.id=q.grn_item_id and g.quality_status='QUALITY_HOLD' and g.quantity_received>0
    for update of g for share of r,p,l;
  if p_inspected>i.quantity_received then raise exception 'Sample exceeds receipt quantity';end if;
  select * into strict lot from public.inventory_lots where grn_item_id=i.id for update;
  if lot.quality_status is distinct from 'QUALITY_HOLD' or lot.component_id is distinct from i.component_id
    or lot.location_id is null or lot.location_id is distinct from i.location_id or lot.lot_number is distinct from i.lot_number
    or lot.reel_id is distinct from i.reel_id or lot.date_code is distinct from i.date_code
    or lot.quantity_available is distinct from i.quantity_received or lot.quantity_received is distinct from i.quantity_received
    or exists(select from public.incoming_inspections where grn_item_id=i.id and id<>q.id)
    then raise exception 'Reconcile receipt lot'; end if;
  if p_status='REJECTED' and not exists (
    select from pg_catalog.pg_trigger where tgrelid='public.incoming_inspections'::regclass
      and tgname='rejected_receipt_ncr' and tgenabled in ('O','A')
      and tgfoid='public.ensure_rejected_receipt_ncr()'::regprocedure
  ) then raise exception 'Supplier NCR automation unavailable'; end if;
  decision_time:=clock_timestamp();
  bucket:=case p_status when 'ACCEPTED' then 'AVAILABLE' when 'REJECTED' then 'REJECTED' else 'QUALITY_HOLD' end;
  insert into public.iqc_decisions values(q.id,decision_time,p_actor,p_status,note,p_inspected,p_defective);
  update public.inventory_lots set quality_status=bucket where grn_item_id=i.id;
  update public.goods_receipt_items set quality_status=bucket where id=i.id;
  update public.incoming_inspections set status=p_status,findings=note,disposition_by=p_actor,
    disposition_at=decision_time,updated_at=decision_time where id=q.id;
end $$;
revoke all on function public.record_iqc_disposition(uuid,uuid,timestamptz,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.record_iqc_disposition(uuid,uuid,timestamptz,text,text,integer,integer) to service_role;
commit;
