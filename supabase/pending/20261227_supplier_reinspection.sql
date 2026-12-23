-- Pending after supplier response. QA evidence only. Approval and stock disposition remain separate.
begin;
create table public.supplier_reinspections (
  id uuid primary key default gen_random_uuid(),
  ncr_id uuid not null references public.supplier_response_evidence(ncr_id),
  vendor_id uuid not null, inspection_id uuid not null references public.incoming_inspections(id),
  reviewer uuid not null, recorded_at timestamptz not null default clock_timestamp(),
  report_ref text not null, findings text not null, outcome text not null check(outcome in ('PASS','FAIL')),
  unique(ncr_id,report_ref)
);
alter table public.supplier_reinspections enable row level security;
revoke all on public.supplier_reinspections from public,anon,authenticated;
grant select on public.supplier_reinspections to authenticated;
create policy linked_review_read on public.supplier_reinspections for select to authenticated
 using (exists(select from public.supplier_ncrs n where n.id=ncr_id and n.vendor_id=supplier_reinspections.vendor_id
   and n.inspection_id=supplier_reinspections.inspection_id));
create function public.record_supplier_reinspection(p_ncr uuid,p_revision timestamptz,p_inspection uuid,
 p_vendor uuid,p_previous uuid,p_report text,p_findings text,p_outcome text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); n public.supplier_ncrs%rowtype; previous public.supplier_reinspections%rowtype; result uuid;
begin
 if actor is null or not coalesce(public.phase6_can_quality(actor) and public.has_permission(actor,'quality.edit'),false)
   then raise insufficient_privilege;end if;
 if coalesce(p_report,'') !~ '[^[:space:]]' or length(p_report)>200 or coalesce(p_findings,'') !~ '[^[:space:]]'
   or length(p_findings)>2000 or p_outcome is null or p_outcome not in ('PASS','FAIL')
   then raise exception 'Report, findings and outcome required';end if;
 select * into strict n from public.supplier_ncrs where id=p_ncr and vendor_id=p_vendor and inspection_id=p_inspection
   and updated_at=p_revision and status in ('OPEN','PENDING') and verified_at is null and verified_by is null for update;
 perform from public.supplier_response_evidence e join public.incoming_inspections q on q.id=n.inspection_id
   where e.ncr_id=n.id and e.vendor_id=n.vendor_id and e.root_cause=n.root_cause and e.corrective_action=n.corrective_action
     and q.grn_id=n.grn_id and q.vendor_id=n.vendor_id and q.status='REJECTED' for share of e,q;
 if not found then raise exception 'Reconcile supplier response and rejected receipt';end if;
 select * into previous from public.supplier_reinspections where ncr_id=n.id order by recorded_at desc,id desc limit 1;
 if previous.id is distinct from p_previous or previous.outcome='PASS'
   then raise exception 'Refresh QA evidence';end if;
 insert into public.supplier_reinspections(ncr_id,vendor_id,inspection_id,reviewer,report_ref,findings,outcome,recorded_at)
 values(n.id,n.vendor_id,n.inspection_id,actor,btrim(p_report),btrim(p_findings),p_outcome,
   greatest(clock_timestamp(),previous.recorded_at+interval '1 microsecond')) returning id into result;
 return result;
end $$;
revoke all on function public.record_supplier_reinspection(uuid,timestamptz,uuid,uuid,uuid,text,text,text) from public,anon;
grant execute on function public.record_supplier_reinspection(uuid,timestamptz,uuid,uuid,uuid,text,text,text) to authenticated;
commit;
