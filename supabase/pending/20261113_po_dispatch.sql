-- Pending after quote_release. Service-only, invoked after a caller-scoped PO read.
-- Never automatically expire an uncertain mail attempt. Reconcile with provider first.
begin;
create table public.purchase_dispatch_attempts(
 id uuid primary key default gen_random_uuid(),
 po_id uuid not null references public.purchase_orders(id),
 actor uuid not null, recipient text not null,
 created_at timestamptz not null default now(), finished_at timestamptz,
 outcome text not null check(outcome in ('PENDING','ACCEPTED','REFUSED','MANUAL')),
 previous_sent_at timestamptz
);
alter table public.purchase_dispatch_attempts enable row level security;
revoke all on public.purchase_dispatch_attempts from public,anon,authenticated;
create unique index one_pending_purchase_dispatch on public.purchase_dispatch_attempts(po_id) where outcome='PENDING';
create function public.record_purchase_dispatch(
 p_actor uuid,p_po uuid,p_address text,p_previous timestamptz,p_action text,p_attempt uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 p public.purchase_orders%rowtype; attempt uuid; stamp timestamptz:=clock_timestamp();
begin
 if p_actor is null or not coalesce(public.can_purchase(p_actor)
 and public.has_permission(p_actor,'procurement.view') and public.has_permission(p_actor,'procurement.edit'),false)
 then raise exception 'Purchase dispatch access denied';end if;
 if nullif(btrim(p_address),'') is null or length(p_address)>320 or p_address ~ '[[:cntrl:]]' then raise exception 'Invalid recipient';end if;
 select * into strict p from public.purchase_orders where id=p_po for update;
 if p.sent_at is distinct from p_previous or p.status='CANCELLED' or
 (p.quote_release_required and not exists(select 1 from public.supplier_order_releases
 where po_id=p.id and lead_id=p.approved_by and released_at=p.approved_at))
 then raise exception 'Order changed or not released';end if;
 if p_action in ('RESERVE','MANUAL') and p_attempt is null then
  insert into public.purchase_dispatch_attempts(po_id,actor,recipient,previous_sent_at,outcome)
  values(p.id,p_actor,p_address,p_previous,'PENDING') returning id into attempt;
  if p_action='RESERVE' then return attempt;end if;
 elsif p_action in ('ACCEPTED','REFUSED') and p_attempt is not null then
  select id into strict attempt from public.purchase_dispatch_attempts where id=p_attempt and po_id=p.id
  and actor=p_actor and recipient=p_address and outcome='PENDING' and previous_sent_at is not distinct from p_previous for update;
 else raise exception 'Invalid dispatch transition';end if;
 if p_action<>'REFUSED' then
  update public.purchase_orders set sent_at=stamp,sent_by=p_actor,sent_to=p_address where id=p.id;
  update public.purchase_orders set status='SENT' where id=p.id and status='DRAFT';
  if not exists(select 1 from public.purchase_orders where id=p.id and sent_at=stamp and sent_by=p_actor
    and sent_to=p_address and status not in ('DRAFT','CANCELLED')) then raise exception 'Dispatch not confirmed';end if;
 end if;
 update public.purchase_dispatch_attempts set outcome=p_action,finished_at=stamp where id=attempt;
 return attempt;
end $$;
revoke all on function public.record_purchase_dispatch(uuid,uuid,text,timestamptz,text,uuid) from public,anon,authenticated;
grant execute on function public.record_purchase_dispatch(uuid,uuid,text,timestamptz,text,uuid) to service_role;
commit;
-- Lead reconciliation requires a provider reference and never initiates an email.
begin;
alter table public.purchase_dispatch_attempts add column resolved_by uuid, add column provider_reference text;
create function public.review_purchase_dispatch(p_po uuid,p_attempt uuid default null,p_result text default null,p_reference text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.purchase_orders%rowtype; d public.purchase_dispatch_attempts%rowtype; lead_ok boolean;
begin
 if a is null or not coalesce(public.can_purchase(a) and public.has_permission(a,'procurement.view') and public.has_permission(a,'procurement.edit'),false)
 then raise exception 'Purchase access required';end if;
 select * into strict p from public.purchase_orders where id=p_po for update;
 select * into d from public.purchase_dispatch_attempts where po_id=p.id and outcome='PENDING' for update;
 if not found then
 if p_attempt is not null then raise exception 'Refresh dispatch';end if;
 return jsonb_build_object('pending',false);
 end if;
 lead_ok:=exists(select 1 from public.departments where department_lead_user_id=a and is_active and code in ('PROC','PUR'));
 if p_attempt is null then
 return jsonb_build_object('pending',true,'attempt',d.id,'recipient',d.recipient,'started',d.created_at,'canResolve',lead_ok and d.created_at<=clock_timestamp()-interval '15 minutes');
 end if;
 if not lead_ok or d.created_at>clock_timestamp()-interval '15 minutes' or d.id<>p_attempt or p_result is null
 or p_result not in ('ACCEPTED','REFUSED') or coalesce(length(btrim(p_reference)),0) not between 3 and 250
 then raise exception 'Check authority, attempt and provider reference';end if;
 if p_result='ACCEPTED' then
 if p.sent_at is distinct from d.previous_sent_at or p.status='CANCELLED' then raise exception 'Reconcile changed order separately';end if;
 update public.purchase_orders set sent_at=d.created_at,sent_by=d.actor,sent_to=d.recipient where id=p.id;
 update public.purchase_orders set status='SENT' where id=p.id and status='DRAFT';
 end if;
 update public.purchase_dispatch_attempts set outcome=p_result,finished_at=clock_timestamp(),resolved_by=a,provider_reference=btrim(p_reference) where id=d.id;
 return jsonb_build_object('resolved',d.id,'result',p_result);
end $$;
revoke all on function public.review_purchase_dispatch(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_purchase_dispatch(uuid,uuid,text,text) to authenticated;
commit;
