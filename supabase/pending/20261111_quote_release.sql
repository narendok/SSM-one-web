-- Review only. Apply together with quote_order before enabling quote drafts.
begin;
alter table public.purchase_orders add column quote_release_required boolean not null default false;
create table public.supplier_order_releases (
 po_id uuid primary key references public.supplier_quote_orders(po_id),
 lead_id uuid not null, released_at timestamptz not null default now(),
 approved_due date not null, revision int not null default 1 check(revision=1)
);
alter table public.supplier_order_releases enable row level security;
revoke all on public.supplier_order_releases from public,authenticated,anon;
do $$ begin
 if exists(select 1 from public.purchase_orders p join public.supplier_quote_orders b on b.po_id=p.id
 where p.status<>'DRAFT' or p.sent_at is not null or p.approved_at is not null or p.approved_by is not null)
 then raise exception 'Reconcile existing quote orders before enabling releases'; end if;
end $$;
update public.purchase_orders p set quote_release_required=true
where exists(select 1 from public.supplier_quote_orders b where b.po_id=p.id);
create function public.require_supplier_release() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='supplier_quote_orders' then
 update public.purchase_orders set quote_release_required=true where id=new.po_id and status='DRAFT';
 if not found then raise exception 'Expected a draft'; end if;
 return new;
 end if;
 if old.quote_release_required or exists(select 1 from public.supplier_quote_orders where po_id=old.id) then
  if not new.quote_release_required then raise exception 'Release required';end if;
  if exists(select 1 from public.supplier_order_releases where po_id=old.id) then
   if not exists(select 1 from public.supplier_order_releases where po_id=old.id and lead_id=new.approved_by
      and released_at=new.approved_at and approved_due=new.original_delivery_date)
    then raise exception 'Release metadata is locked';end if;
  elsif new.approved_at is not null or new.approved_by is not null or new.sent_at is not null
   or new.sent_by is not null or new.sent_to is not null or new.status not in ('DRAFT','CANCELLED')
   then raise exception 'Purchase lead release required'; end if;
 end if;
 return new;
end $$;
create trigger require_release_on_link after insert on public.supplier_quote_orders
 for each row execute function public.require_supplier_release();
create trigger check_quote_release before update on public.purchase_orders
 for each row execute function public.require_supplier_release();

create function public.release_supplier_order(p_po uuid,p_due date,p_total numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.purchase_orders%rowtype; b public.supplier_quote_orders%rowtype;
begin
 if a is null or not coalesce(public.can_purchase(a) and public.has_permission(a,'procurement.edit') and
 public.has_permission(a,'procurement.view'),false) or not exists(select 1 from public.departments
 where department_lead_user_id=a and is_active and code in ('PROC','PUR')) then raise exception 'Purchase lead required';end if;
 select * into strict p from public.purchase_orders where id=p_po and quote_release_required and status='DRAFT'
 and approved_at is null and expected_delivery_date=p_due and original_delivery_date=p_due
 and total_amount=p_total and p_due>=current_date for update;
 select * into strict b from public.supplier_quote_orders where po_id=p.id;
 perform 1 from public.quotations q join public.supplier_quote_decisions d on d.id=b.decision_id and d.quotation_id=q.id
 join public.vendors v on v.id=q.vendor_id join public.supplier_quote_originals e on e.quotation_id=q.id
 join public.drive_nodes n on n.id=e.node_id
 where q.id=b.quotation_id and q.rfq_id=b.rfq_id and q.vendor_id=p.vendor_id
 and v.is_active and v.supplier_status='APPROVED' and q.status='CONFIRMED' and d.action='FIN'
 and (q.valid_until is null or q.valid_until>=current_date) and q.source_file_path=e.storage_path
 and not n.is_trashed and n.project_id is not distinct from p.project_id
 and exists(select 1 from storage.objects where bucket_id='project-drive' and name=e.storage_path)
 and d.snapshot->'lines'=(select jsonb_agg(to_jsonb(t) order by t.id) from public.quotation_items t where quotation_id=q.id)
 and ((d.snapshot->'quote') - array['status','updated_at','reviewed_at','reviewed_by','review_notes']) =
 (to_jsonb(q) - array['status','updated_at','reviewed_at','reviewed_by','review_notes']) for share of q,v,n;
 if not found then raise exception 'Recheck quote approval and eligibility';end if;
 if p.source_request_id is not null then
 perform 1 from public.purchase_requests where id=p.source_request_id and status='APPROVED'
 and project_id is not distinct from p.project_id for share;
 if not found then raise exception 'Recheck source approval';end if;
 end if;
 insert into public.supplier_order_releases(po_id,lead_id,approved_due) values(p.id,a,p_due);
 update public.purchase_orders set approved_by=a,approved_at=now() where id=p.id;
 return p.id;
end $$;
revoke all on function public.release_supplier_order(uuid,date,numeric) from public,anon,authenticated;
grant execute on function public.release_supplier_order(uuid,date,numeric) to authenticated;
commit;
