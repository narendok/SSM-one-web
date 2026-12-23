-- Pending after supplier response. Review defaults: >168 hours, two concurrent overdue inspections.
-- Owner scheduler after validation only: select cron.schedule('ssm-scar-overdue','*/15 * * * *','select public.notify_overdue_scar()');
begin;
create view public.outstanding_supplier_claims with (security_invoker=true) as
 select n.id,n.inspection_id,n.vendor_id,n.grn_id,n.created_at
 from public.supplier_ncrs n join public.incoming_inspections i
 on i.id=n.inspection_id and i.vendor_id=n.vendor_id and i.grn_id=n.grn_id and i.status='REJECTED'
 where n.status in ('OPEN','PENDING') and n.verified_by is null and n.verified_at is null
   and n.created_at < statement_timestamp()-interval '168 hours'
   and not exists(select from public.supplier_response_evidence e where e.ncr_id=n.id
     and e.vendor_id=n.vendor_id and e.root_cause=n.root_cause and e.corrective_action=n.corrective_action
     and e.evidence_ref ~ '[^[:space:]]' and e.containment ~ '[^[:space:]]'
     and e.root_cause ~ '[^[:space:]]' and e.corrective_action ~ '[^[:space:]]');
revoke all on public.outstanding_supplier_claims from public,anon,authenticated;

create function public.notify_overdue_scar() returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare delivered integer;
begin
 with leads as (
   select distinct e.user_id recipient from public.departments d join public.employees e on e.user_id=d.department_lead_user_id
   where d.is_active and e.employment_status='ACTIVE' and (
    (d.code='QA' and public.phase6_can_quality(e.user_id) and public.has_permission(e.user_id,'quality.view'))
    or (d.code in ('PUR','PROC') and public.can_purchase(e.user_id) and public.has_permission(e.user_id,'procurement.view')))
 ), due as (
   select c.id,c.grn_id,l.recipient,'scar-overdue:'||c.id::text event_key
   from public.outstanding_supplier_claims c join public.supplier_ncrs n on n.id=c.id cross join leads l
   where not exists(select from public.notifications t where t.user_id=l.recipient and t.event_key='scar-overdue:'||c.id::text)
   order by c.created_at,c.id,l.recipient limit 100 for update of n skip locked
 )
 insert into public.notifications(user_id,category,title,body,target_url,target_entity_type,target_entity_id,event_key)
 select recipient,'SYSTEM','Supplier response review overdue',
   'Check the supplier response and containment evidence with Purchase and QA. The claim is over seven days old.',
   '/procurement/supplier-quality?grn='||grn_id::text,'supplier_ncr',id,event_key from due
 on conflict(user_id,event_key) where event_key is not null do nothing;
 get diagnostics delivered=row_count;
 return delivered;
end $$;
revoke all on function public.notify_overdue_scar() from public,anon,authenticated,service_role;

create function public.supplier_review_flags(p_vendors uuid[]) returns table(vendor_id uuid,open_count bigint)
language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(
   (public.can_purchase(actor) and public.has_permission(actor,'procurement.view')) or
   (public.phase6_can_quality(actor) and public.has_permission(actor,'quality.view')),false)
 then raise insufficient_privilege;end if;
 if cardinality(p_vendors)>100 then raise exception 'Maximum 100 suppliers per page';end if;
 return query select c.vendor_id,count(distinct c.inspection_id) from public.outstanding_supplier_claims c
 where c.vendor_id=any(p_vendors) group by c.vendor_id having count(distinct c.inspection_id)>=2;
end $$;
revoke all on function public.supplier_review_flags(uuid[]) from public,anon;
grant execute on function public.supplier_review_flags(uuid[]) to authenticated;
commit;
