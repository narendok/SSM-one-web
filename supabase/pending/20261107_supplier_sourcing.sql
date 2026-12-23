-- Review only. Verify rfq and quotation number-series keys and default invitation
-- status against the controlled database before activation. No mail is sent here.
begin;
create table public.supplier_sourcing_requests(
 actor uuid not null,request_id uuid not null,kind text not null,payload jsonb not null,
 result_id uuid,created_at timestamptz not null default now(),primary key(actor,request_id)
);
alter table public.supplier_sourcing_requests enable row level security;
revoke all on public.supplier_sourcing_requests from public,anon,authenticated;

create function public.save_supplier_sourcing(p_actor uuid,p_request uuid,p_kind text,p_payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 existing public.supplier_sourcing_requests%rowtype;
 result uuid; serial_no text; pr uuid; project uuid; ids uuid[]; rfq uuid; supplier uuid;
 line jsonb; expected int; actual int; code text;
begin
 if p_actor is null or not coalesce(public.can_purchase(p_actor) and public.has_permission(p_actor,'procurement.view')
 and public.has_permission(p_actor,'procurement.edit'),false) then raise exception 'Purchase access required';end if;
 insert into public.supplier_sourcing_requests(actor,request_id,kind,payload) values(p_actor,p_request,p_kind,p_payload)
 on conflict(actor,request_id) do nothing;
 if not found then
  select * into strict existing from public.supplier_sourcing_requests where actor=p_actor and request_id=p_request for update;
  if existing.kind<>p_kind or existing.payload<>p_payload or existing.result_id is null then raise exception 'Check the previous save before editing';end if;
  return existing.result_id;
 end if;
 if p_kind='RFQ' then
  pr:=(p_payload->>'_purchase_request_id')::uuid;
  if pr is not null then
   select project_id into strict project from public.purchase_requests where id=pr and status='APPROVED' for share;
  end if;
  if project is distinct from (p_payload->>'_project_id')::uuid then raise exception 'Request project changed';end if;
  select array_agg(value::uuid order by value) into ids from jsonb_array_elements_text(p_payload->'_vendor_ids');
  if coalesce(cardinality(ids),0)=0 then raise exception 'Suppliers required';end if;
  perform 1 from public.vendors where id=any(ids) and is_active and supplier_status='APPROVED' order by id for share;
  get diagnostics actual=row_count;
  if actual<>cardinality(ids) then raise exception 'Recheck suppliers';end if;
  serial_no:=public.next_business_number('rfq','PUR/PD',null);
  if nullif(btrim(serial_no),'') is null then raise exception 'Missing RFQ series';end if;
  insert into public.rfqs(rfq_number,purchase_request_id,project_id,response_due_date,terms,created_by)
  values(serial_no,pr,project,(p_payload->>'_response_due_date')::date,p_payload->>'_terms',p_actor)
  returning id into result;
  insert into public.rfq_vendors(rfq_id,vendor_id) select result,id from unnest(ids) id;
  get diagnostics actual=row_count;
  if actual<>cardinality(ids) then raise exception 'Incomplete invitations';end if;
 elsif p_kind='QUOTE' then
  rfq:=(p_payload->>'_rfq_id')::uuid;
  supplier:=(p_payload->>'_vendor_id')::uuid;
  code:=p_payload->>'_currency';
  if code is null or code !~ '^[A-Z]{3}$' or (p_payload->>'_valid_until')::date<(p_payload->>'_quoted_at')::date
  or (p_payload->>'_lead_time_days')::integer<0 then raise exception 'Invalid quote terms';end if;
  perform 1 from public.rfqs r join public.rfq_vendors i on i.rfq_id=r.id join public.vendors v on v.id=i.vendor_id
  where r.id=rfq and v.id=supplier and v.is_active and v.supplier_status='APPROVED'
  and r.status::text not in ('CLOSED','CANCELLED','CANCELED','EXPIRED','AWARDED','REJECTED','REVOKED','WITHDRAWN','DECLINED')
  and i.status::text not in ('CLOSED','CANCELLED','CANCELED','EXPIRED','AWARDED','REJECTED','REVOKED','WITHDRAWN','DECLINED')
  for share of r,i,v;
  if not found then raise exception 'Recheck RFQ invitation';end if;
  expected:=jsonb_array_length(p_payload->'_items');
  if coalesce(expected,0)=0 then raise exception 'Quote lines required';end if;
  serial_no:=public.next_business_number('quotation','PUR/PD',null);
  if nullif(btrim(serial_no),'') is null then raise exception 'Missing quotation series';end if;
  insert into public.quotations(quotation_number,rfq_id,vendor_id,currency,quoted_at,valid_until,lead_time_days,payment_terms,status,created_by)
  values(serial_no,rfq,supplier,code,(p_payload->>'_quoted_at')::date,(p_payload->>'_valid_until')::date,
  (p_payload->>'_lead_time_days')::integer,p_payload->>'_payment_terms','NEEDS_REVIEW',p_actor) returning id into result;
  for line in select value from jsonb_array_elements(p_payload->'_items') loop
   if coalesce((line->>'quantity')::numeric,0)<=0 or coalesce((line->>'unit_price')::numeric,-1)<0 or
   (line->>'moq')::numeric<=0 or (line->>'lead_time_days')::integer<0 or
   coalesce(nullif(btrim(line->>'mpn'),''),nullif(btrim(line->>'description'),''),line->>'component_id') is null
   then raise exception 'Invalid quote line';end if;
   insert into public.quotation_items(quotation_id,component_id,mpn,description,quantity,unit_price,moq,lead_time_days,notes)
   values(result,(line->>'component_id')::uuid,line->>'mpn',line->>'description',(line->>'quantity')::numeric,
   (line->>'unit_price')::numeric,(line->>'moq')::numeric,(line->>'lead_time_days')::integer,line->>'notes');
  end loop;
  if (select count(*) from public.quotation_items where quotation_id=result)<>expected then raise exception 'Incomplete quote';end if;
 else raise exception 'Unexpected sourcing action';end if;
 update public.supplier_sourcing_requests set result_id=result where actor=p_actor and request_id=p_request;
 return result;
end $$;
revoke all on function public.save_supplier_sourcing(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_supplier_sourcing(uuid,uuid,text,jsonb) to service_role;
commit;
