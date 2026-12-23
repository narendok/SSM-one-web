-- Review only, after 20261109. One full award per RFQ. No automatic release.
begin;
create table public.supplier_quote_orders(
 rfq_id uuid primary key references public.rfqs(id),
 quotation_id uuid unique not null references public.quotations(id),
 po_id uuid unique not null references public.purchase_orders(id),
 decision_id bigint not null references public.supplier_quote_decisions(id),
 created_by uuid not null, created_at timestamptz not null default now()
);
alter table public.supplier_quote_orders enable row level security;
revoke all on public.supplier_quote_orders from public,anon,authenticated;
create function public.protect_quoted_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='purchase_orders' then
  if exists(select 1 from public.supplier_quote_orders where po_id=old.id)
  and row(new.po_number,new.vendor_id,new.tax_amount,new.total_amount,new.currency,new.source_request_id,new.project_id,new.original_delivery_date,new.notes)
  is distinct from row(old.po_number,old.vendor_id,old.tax_amount,old.total_amount,old.currency,old.source_request_id,old.project_id,old.original_delivery_date,old.notes)
  then raise exception 'Approved order terms locked'; end if;
 else
  if exists(select 1 from public.supplier_quote_orders where po_id in (old.po_id,new.po_id))
  and (tg_op<>'UPDATE' or row(new.id,new.po_id,new.component_id,new.mpn,new.description,new.quantity_ordered,new.unit_cost)
  is distinct from row(old.id,old.po_id,old.component_id,old.mpn,old.description,old.quantity_ordered,old.unit_cost))
  then raise exception 'Approved order lines locked'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger protect_quote_header before update on public.purchase_orders for each row execute function public.protect_quoted_order();
create trigger protect_quote_lines before insert or update or delete on public.purchase_order_items for each row execute function public.protect_quoted_order();
create function public.draft_supplier_order(p_quote uuid,p_due date,p_tax numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 a uuid:=auth.uid();
 q public.quotations%rowtype;
 r public.rfqs%rowtype;
 fin public.supplier_quote_decisions%rowtype;
 buyer public.supplier_quote_decisions%rowtype;
 evidence public.supplier_quote_originals%rowtype;
 old_order public.supplier_quote_orders%rowtype;
 lines jsonb; price numeric; result uuid; num text; saved jsonb;
begin
 if a is null or not coalesce(public.can_purchase(a) and public.has_permission(a,'procurement.view')
 and public.has_permission(a,'procurement.edit') and public.has_permission(a,'documents.view'),false) then
 raise exception 'Purchase edit and document access required'; end if;
 select * into strict q from public.quotations where id=p_quote and status='CONFIRMED' for update;
 select * into strict r from public.rfqs where id=q.rfq_id for update;
 select * into old_order from public.supplier_quote_orders where rfq_id=r.id;
 if found then
   if old_order.quotation_id<>q.id then raise exception 'RFQ already awarded'; end if;
   if not exists(select 1 from public.purchase_orders where id=old_order.po_id and tax_amount=p_tax and original_delivery_date=p_due)
   then raise exception 'Order already exists with different terms'; end if;
   return old_order.po_id;
 end if;
 if p_due is null or p_due<current_date or p_tax is null or p_tax<0 or p_tax::text in ('NaN','Infinity') or
 p_tax<>round(p_tax,2) then raise exception 'Check delivery date and tax'; end if;
 if q.valid_until<current_date or r.status::text in ('CLOSED','CANCELLED','CANCELED','EXPIRED','REJECTED','AWARDED') then raise exception 'Quote or RFQ closed'; end if;
 perform 1 from public.vendors v join public.rfq_vendors i on i.vendor_id=v.id
 where i.rfq_id=r.id and v.id=q.vendor_id and v.is_active and v.supplier_status='APPROVED'
 and i.status::text not in ('CANCELLED','REVOKED','WITHDRAWN','DECLINED','REJECTED','EXPIRED') for share of v,i;
 if not found then raise exception 'Recheck supplier eligibility'; end if;
 if r.purchase_request_id is not null then
 perform 1 from public.purchase_requests where id=r.purchase_request_id and status='APPROVED' and project_id is not distinct from r.project_id for share;
 if not found then raise exception 'Recheck approved request'; end if;
 end if;
 select * into strict fin from public.supplier_quote_decisions where quotation_id=q.id order by id desc limit 1;
 select * into strict buyer from public.supplier_quote_decisions where quotation_id=q.id and id<fin.id order by id desc limit 1;
 if fin.action<>'FIN' or buyer.action<>'PUR' or buyer.actor=fin.actor or fin.actor is distinct from q.reviewed_by
 or fin.snapshot<>buyer.snapshot then raise exception 'Both lead approvals required'; end if;
 select * into strict evidence from public.supplier_quote_originals where quotation_id=q.id and storage_path=q.source_file_path;
 perform 1 from public.drive_nodes n join storage.objects o on o.bucket_id=n.storage_bucket and o.name=evidence.storage_path
 where n.id=evidence.node_id and not n.is_trashed and n.storage_bucket='project-drive'
 and n.project_id is not distinct from r.project_id and
 ((n.current_version=evidence.revision and n.storage_path=evidence.storage_path and n.sha256_checksum=evidence.checksum)
 or (n.current_version>evidence.revision and exists(select 1 from public.drive_node_revisions h where h.node_id=n.id
 and h.version=evidence.revision and h.storage_path=evidence.storage_path and h.sha256_checksum=evidence.checksum))) for share of n;
 if not found then raise exception 'Original unavailable'; end if;
 perform 1 from public.quotation_items where quotation_id=q.id order by id for update;
 select jsonb_agg(to_jsonb(t) order by t.id),sum(quantity*unit_price) into lines,price from public.quotation_items t where quotation_id=q.id;
 if lines is null or fin.snapshot->'lines' is distinct from lines or fin.snapshot->'original' is distinct from to_jsonb(evidence)
 or ((fin.snapshot->'quote') - array['status','updated_at','reviewed_at','reviewed_by','review_notes']) is distinct from
 (to_jsonb(q) - array['status','updated_at','reviewed_at','reviewed_by','review_notes']) then raise exception 'Approved quote changed'; end if;
 if exists(select 1 from public.quotation_items where quotation_id=q.id and
 (nullif(btrim(mpn),'') is null or quantity<=0 or unit_price<0 or quantity<moq)) then raise exception 'Recheck part numbers, quantities and MOQ'; end if;
 num:=public.next_business_number('purchase_order','PUR/PD',null);
 if num is null or num !~ '^HLPL-PO-[0-9]{4}-[0-9]{4,}$' then raise exception 'Controlled PO numbering unavailable'; end if;
 insert into public.purchase_orders(po_number,status,created_by,vendor_id,currency,source_request_id,project_id,expected_delivery_date,original_delivery_date,tax_amount,total_amount,notes)
 values(num,'DRAFT',a,q.vendor_id,q.currency,r.purchase_request_id,r.project_id,p_due,p_due,p_tax,round(price+p_tax,2),
 concat_ws(chr(10),'Approved quote '||q.quotation_number, q.payment_terms)) returning id into result;
 insert into public.purchase_order_items(po_id,component_id,mpn,description,quantity_ordered,unit_cost)
 select result,component_id,mpn,description,quantity,unit_price from public.quotation_items where quotation_id=q.id order by id;
 select jsonb_agg(jsonb_build_array(component_id,mpn,description,quantity_ordered,unit_cost) order by component_id,mpn,description,quantity_ordered,unit_cost)
 into saved from public.purchase_order_items where po_id=result;
 if saved is distinct from (select jsonb_agg(jsonb_build_array(component_id,mpn,description,quantity,unit_price) order by component_id,mpn,description,quantity,unit_price)
 from public.quotation_items where quotation_id=q.id) then raise exception 'Order lines not verified'; end if;
 if not exists(select 1 from public.purchase_orders where id=result and status='DRAFT' and vendor_id=q.vendor_id and currency=q.currency
 and total_amount=round(price+p_tax,2) and tax_amount=p_tax and expected_delivery_date=p_due) then raise exception 'Order totals not verified';end if;
 insert into public.supplier_quote_orders(rfq_id,quotation_id,po_id,decision_id,created_by) values(r.id,q.id,result,fin.id,a);
 return result;
end $$;
revoke all on function public.draft_supplier_order(uuid,date,numeric) from public,anon,authenticated;
grant execute on function public.draft_supplier_order(uuid,date,numeric) to authenticated;
commit;
