-- Pending after supplier reinspection. Confirm QA lead matrix, VERIFIED enum and UTC month boundaries before activation.
begin;
create function public.can_verify_supplier_action(p_ncr uuid,p_pass uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select from public.departments d join public.supplier_reinspections r on r.id=p_pass and r.ncr_id=p_ncr
   join public.supplier_response_evidence e on e.ncr_id=r.ncr_id
   where d.code='QA' and d.is_active and d.department_lead_user_id=auth.uid()
   and public.phase6_can_quality(auth.uid()) and public.has_permission(auth.uid(),'quality.edit')
   and r.outcome='PASS' and r.reviewer<>auth.uid() and e.recorded_by<>auth.uid())
$$;
revoke all on function public.can_verify_supplier_action(uuid,uuid) from public,anon;
grant execute on function public.can_verify_supplier_action(uuid,uuid) to authenticated;
create function public.verify_supplier_action(p_ncr uuid,p_revision timestamptz,p_pass uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); n public.supplier_ncrs%rowtype; r public.supplier_reinspections%rowtype;
begin
 if actor is null or not coalesce(public.phase6_can_quality(actor) and public.has_permission(actor,'quality.edit'),false)
   or not exists(select from public.departments where code='QA' and is_active and department_lead_user_id=actor)
 then raise insufficient_privilege; end if;
 select * into strict n from public.supplier_ncrs where id=p_ncr and updated_at=p_revision
   and status in ('OPEN','PENDING') and verified_at is null and verified_by is null for update;
 select * into strict r from public.supplier_reinspections where ncr_id=n.id order by recorded_at desc,id desc limit 1;
 if r.id is distinct from p_pass or r.outcome<>'PASS' or r.vendor_id is distinct from n.vendor_id
   or r.inspection_id is distinct from n.inspection_id or r.reviewer=actor then raise exception 'Independent review of latest pass required';end if;
 perform from public.supplier_response_evidence e join public.incoming_inspections q on q.id=n.inspection_id
   where e.ncr_id=n.id and e.vendor_id=n.vendor_id and e.recorded_by<>actor and e.root_cause=n.root_cause
   and e.corrective_action=n.corrective_action and q.vendor_id=n.vendor_id and q.grn_id=n.grn_id and q.status='REJECTED'
   for share of e,q;
 if not found then raise exception 'Reconcile response and inspection';end if;
 update public.supplier_ncrs set verified_by=actor,verified_at=clock_timestamp(),updated_at=clock_timestamp(),status='VERIFIED'
 where id=n.id;
 return n.id;
end $$;
revoke all on function public.verify_supplier_action(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.verify_supplier_action(uuid,timestamptz,uuid) to authenticated;

-- Company-wide operational summary limited to assigned leads. No vendor grades or inferred defect measurements.
create function public.supplier_month_metrics(p_month date)
returns table(vendor_id uuid,vendor_name text,receipts bigint,dated bigint,on_time bigint,
 lots bigint,accepted bigint,rejected bigint,measured bigint,inspected bigint,defective bigint,claims bigint,responded bigint,within_sla bigint,overdue bigint,verified bigint)
language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); start_at timestamptz:=p_month::timestamp at time zone 'UTC';
 end_at timestamptz:=(p_month+interval '1 month') at time zone 'UTC';
begin
 if actor is null or not exists(select from public.departments d where d.is_active and d.department_lead_user_id=actor and
  ((d.code='QA' and public.phase6_can_quality(actor) and public.has_permission(actor,'quality.edit'))
   or (d.code in ('PUR','PROC') and public.can_purchase(actor) and public.has_permission(actor,'procurement.edit'))))
 then raise insufficient_privilege;end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Use month start';end if;
 return query
 with grns as (
   select g.id,p.vendor_id as supplier,(g.created_at at time zone 'UTC')::date as arrived,p.original_delivery_date as due
   from public.goods_receipt_notes g join public.purchase_orders p on p.id=g.po_id
   where g.created_at>=start_at and g.created_at<end_at and p.vendor_id is not null
 ), deliveries as (
   select supplier,count(*) total,count(due) known,count(*) filter(where arrived<=due) timely from grns group by supplier
 ), inspections as (
   select g.supplier,count(*) total,count(*) filter(where q.status='ACCEPTED') passed,
     count(*) filter(where q.status='REJECTED') failed,
     count(d.inspected) measured,sum(d.inspected) inspected,sum(d.defective) defective
   from grns g join public.incoming_inspections q on q.grn_id=g.id and q.vendor_id=g.supplier
   left join public.iqc_decisions d on d.inspection_id=q.id and d.decided_at=q.disposition_at and d.reviewer=q.disposition_by
     and d.outcome=q.status and d.outcome in ('ACCEPTED','REJECTED')
   group by g.supplier
 ), cases as (
   select n.vendor_id supplier,n.verified_by,n.verified_at,e.recorded_at,
     coalesce((n.response_due_date+1)::timestamp at time zone 'UTC',n.created_at+interval '168 hours') deadline
   from public.supplier_ncrs n join public.incoming_inspections q on q.id=n.inspection_id
     and q.vendor_id=n.vendor_id and q.grn_id=n.grn_id and q.status='REJECTED'
   left join public.supplier_response_evidence e on e.ncr_id=n.id and e.vendor_id=n.vendor_id
     and e.root_cause=n.root_cause and e.corrective_action=n.corrective_action
   where n.created_at>=start_at and n.created_at<end_at
 ), actions as (
   select supplier,count(*) total,count(recorded_at) responses,count(*) filter(where recorded_at<deadline) timely,
     count(*) filter(where recorded_at is null and now()>=deadline) late,
     count(*) filter(where verified_by is not null and verified_at is not null) checked from cases group by supplier
 )
 select v.id,v.name::text,coalesce(d.total,0),coalesce(d.known,0),coalesce(d.timely,0),coalesce(i.total,0),
   coalesce(i.passed,0),coalesce(i.failed,0),
   coalesce(i.measured,0),coalesce(i.inspected,0),coalesce(i.defective,0),coalesce(a.total,0),coalesce(a.responses,0),coalesce(a.timely,0),
   coalesce(a.late,0),coalesce(a.checked,0)
 from public.vendors v left join deliveries d on d.supplier=v.id left join inspections i on i.supplier=v.id
 left join actions a on a.supplier=v.id where d.total is not null or a.total is not null order by v.name,v.id;
end $$;
revoke all on function public.supplier_month_metrics(date) from public,anon;
grant execute on function public.supplier_month_metrics(date) to authenticated;
commit;
