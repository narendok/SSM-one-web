-- Pending after 20261108_supplier_quote_original. No authority to issue a PO.
begin;
create table public.supplier_quote_decisions (
 id bigint generated always as identity primary key,
 quotation_id uuid not null references public.quotations(id),
 actor uuid not null, recorded_at timestamptz not null default clock_timestamp(),
 action text not null check(action in ('RECOMMEND','PUR','FIN','REJECT')),
 reason text not null check(length(btrim(reason)) between 1 and 1000),
 snapshot jsonb not null
);
alter table public.supplier_quote_decisions enable row level security;
revoke all on public.supplier_quote_decisions from public,anon,authenticated;

-- No direct grants on the event table. Only an actor with existing purchasing
-- access may review a linked original. The caller cannot supply an actor ID.
create function public.supplier_quote_review(p_id uuid,p_action text default 'READ',
 p_reason text default '',p_expected bigint default 0,p_version text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a uuid:=auth.uid();
 q public.quotations%rowtype;
 ev public.supplier_quote_decisions%rowtype;
 proof public.supplier_quote_originals%rowtype;
 lines jsonb; snap jsonb; stage text; allowed text; editor boolean; buyer boolean; finance boolean;
begin
 if a is null or not coalesce(public.can_purchase(a) and public.has_permission(a,'procurement.view')
    and public.has_permission(a,'documents.view'),false) then raise exception 'Purchase and document access required'; end if;
 select * into strict q from public.quotations where id=p_id and status='NEEDS_REVIEW' for update;
 select * into strict proof from public.supplier_quote_originals where quotation_id=q.id
 and vendor_id=q.vendor_id and rfq_id=q.rfq_id and storage_path=q.source_file_path;
 perform 1 from public.rfqs r join public.drive_nodes n on n.id=proof.node_id
 join public.vendors v on v.id=q.vendor_id
 join public.rfq_vendors i on i.rfq_id=r.id and i.vendor_id=v.id
 where r.id=q.rfq_id and n.project_id is not distinct from r.project_id and not n.is_trashed
 and n.node_type='FILE' and n.storage_bucket='project-drive'
 and v.is_active and v.supplier_status='APPROVED'
 and r.status::text not in ('CLOSED','CANCELLED','EXPIRED','AWARDED','REJECTED','CANCELED')
 and i.status::text not in ('CANCELLED','REVOKED','WITHDRAWN','DECLINED','REJECTED','EXPIRED')
 and ((n.current_version=proof.revision and n.storage_path=proof.storage_path and n.sha256_checksum=proof.checksum)
 or (n.current_version>proof.revision and exists(select 1 from public.drive_node_revisions h where h.node_id=n.id
 and h.version=proof.revision and h.storage_path=proof.storage_path and h.sha256_checksum=proof.checksum)))
 and exists(select 1 from storage.objects o where o.bucket_id=n.storage_bucket and o.name=proof.storage_path)
 for share of n,v,r,i;
 if not found then raise exception 'Recheck original, supplier and RFQ'; end if;
 perform 1 from public.quotation_items where quotation_id=q.id order by id for update;
 select jsonb_agg(to_jsonb(t) order by t.id) into lines from public.quotation_items t where quotation_id=q.id;
 if lines is null then raise exception 'Missing quote lines'; end if;
 snap:=jsonb_build_object('quote',to_jsonb(q),'lines',lines,'original',to_jsonb(proof));
 select * into ev from public.supplier_quote_decisions where quotation_id=q.id order by id desc limit 1;
 stage:=case when ev.snapshot is distinct from snap then 'RECOMMEND' when ev.action='RECOMMEND' then 'PUR' else 'FIN' end;
 editor:=public.has_permission(a,'procurement.edit');
 buyer:=editor and exists(select 1 from public.departments where is_active and code in ('PROC','PUR') and department_lead_user_id=a);
 finance:=public.has_permission(a,'finance.edit') and exists(select 1 from public.departments where is_active and code='FIN' and department_lead_user_id=a);
 if stage='FIN' and (not coalesce(public.has_permission(ev.actor,'procurement.edit'),false) or not exists(select 1 from public.departments where is_active and code in ('PROC','PUR') and department_lead_user_id=ev.actor)) then stage:='RECOMMEND'; end if;
 if (stage='RECOMMEND' and editor) or (stage='PUR' and buyer) or (stage='FIN' and finance and a<>ev.actor and public.has_permission(ev.actor,'procurement.edit')) then allowed:=stage; end if;
 if p_action='READ' then
 return jsonb_build_object('stage',stage,'allowed',allowed,'event',coalesce(ev.id,0),'version',md5(snap::text), 'vendor',q.vendor_id,'rfq',q.rfq_id,'revision',proof.revision,'currency',q.currency,'terms',q.payment_terms,'validity',q.valid_until,'subtotal',(select sum(quantity*unit_price) from public.quotation_items where quotation_id=q.id),
 'previous',case when stage<>'RECOMMEND' then ev.reason end,
 'recommendation',case when stage<>'RECOMMEND' then (select reason from public.supplier_quote_decisions where quotation_id=q.id and action='RECOMMEND' order by id desc limit 1) end);
 end if;
 if allowed is null or p_action is null or p_action not in (allowed,'REJECT') or p_expected is distinct from coalesce(ev.id,0)
 or p_version is distinct from md5(snap::text) or p_version is null then raise exception 'Review changed or authority missing'; end if;
 if p_action<>'REJECT' and q.valid_until<current_date then raise exception 'Quotation expired'; end if;
 insert into public.supplier_quote_decisions(quotation_id,actor,action,reason,snapshot) values(q.id,a,p_action,btrim(p_reason),snap);
 if p_action in ('REJECT','FIN') then
 update public.quotations set status='REJECTED',reviewed_at=now(),reviewed_by=a,review_notes=btrim(p_reason)
 where id=q.id and p_action='REJECT';
 update public.quotations set status='CONFIRMED',reviewed_at=now(),reviewed_by=a,review_notes=btrim(p_reason)
 where id=q.id and p_action='FIN';
 end if;
 return jsonb_build_object('saved',p_action,'quote',q.id);
end $$;
revoke all on function public.supplier_quote_review(uuid,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.supplier_quote_review(uuid,text,text,bigint,text) to authenticated;
commit;
