-- Pending after 20261231. Trusted policy router only. An assignment represents the
-- final independent review after all prior matrix stages. No client assignment grants.
begin;
create table public.ap_review_assignments(
 id uuid primary key, reservation_id uuid not null references public.ap_milestone_bindings(reservation_id),
 matrix_revision uuid not null, assigned_to uuid not null, assigned_at timestamptz not null,
 expires_at timestamptz not null, revoked_at timestamptz, ceiling numeric not null check(ceiling>0 and ceiling<'Infinity'::numeric),
 currency text not null, expected jsonb not null, check(expires_at>assigned_at)
);
create unique index ap_one_assignment on public.ap_review_assignments(reservation_id) where revoked_at is null;
alter table public.ap_review_assignments enable row level security;
revoke all on public.ap_review_assignments from public,anon,authenticated;

-- Snapshot produced from the bound settlement, never from client data.
create function public.freeze_ap_assignment() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if tg_op='DELETE' or old.revoked_at is not null or new.revoked_at is null
   or (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at')
 then raise exception 'Only revocation allowed' using errcode='23514';end if;
 return new;
end $$;
create trigger freeze_assignment before update or delete on public.ap_review_assignments
 for each row execute function public.freeze_ap_assignment();

create view public.ap_matrix_source with (security_invoker=true) as
 select b.reservation_id,m.id milestone_id,m.amount,m.currency,m.requested_by,r.actor,s.verified_by,
 x.requester,x.id exception_id,v.review_result,
 jsonb_build_object('milestone',m.id,'amount',m.amount,'currency',m.currency,'requester',m.requested_by,
 'order',r.po_id,'vendor',r.vendor_id,'reserved_by',r.actor,'reservation',r.id,
 'reservation',r.id,'invoice',s.invoice_ref,'line',s.line_ref,'document',s.document_revision,'policy',s.policy_revision,
 'units',s.units,'unit_price',s.unit_price,'po_price',r.po_price,'tax',s.tax,'approved_tax',s.approved_tax,
 'tax_revision',s.tax_source_revision,'verified_by',s.verified_by,'verified_at',extract(epoch from s.verified_at),
 'price_allowance',p.price_allowance,'tax_allowance',p.tax_allowance,'precision',p.decimal_places,
 'receipt',r.receipt_item_id,'inspection',r.inspection_id,'qa',i.disposition_by,'accepted_at',extract(epoch from i.disposition_at),
 'result',v.review_result,'exception',x.id,'reason',x.reason,'applicant',x.requester) snapshot
 from public.ap_milestone_bindings b join public.payment_milestones m on m.id=b.milestone_id
 join public.ap_receipt_reservations r on r.id=b.reservation_id and r.po_id=m.po_id and r.currency=m.currency and r.vendor_id=m.vendor_id
 join public.ap_verified_line_snapshot s on s.reservation_id=r.id and s.document_revision=b.document_revision and s.policy_revision=b.policy_revision
 join public.ap_match_policy_snapshot p on p.revision=s.policy_revision
 join public.incoming_inspections i on i.id=r.inspection_id
 join public.ap_line_review v on v.reservation_id=r.id
 left join public.ap_exception_requests x on x.reservation_id=r.id and x.document_revision=b.document_revision
   and x.policy_revision=b.policy_revision and x.review_result=v.review_result
 where v.review_result='LINE_CHECKS_PASSED' or x.id is not null;
revoke all on public.ap_matrix_source from public,anon,authenticated;

create function public.current_ap_assignment(p_reservation uuid)
returns table(assignment uuid,matrix uuid,details jsonb)
language sql stable security definer set search_path=pg_catalog as $$
 select a.id,a.matrix_revision,a.expected from public.ap_review_assignments a
 join public.ap_matrix_source s on s.reservation_id=a.reservation_id and s.snapshot=a.expected
 join public.payment_milestones m on m.id=s.milestone_id
 where a.reservation_id=p_reservation and a.assigned_to=auth.uid()
 and public.has_permission(auth.uid(),'finance.edit') and public.has_permission(auth.uid(),'finance.view')
 and (public.can_inward(auth.uid()) or public.phase6_can_quality(auth.uid()))
 and m.status not in ('APPROVED','PAID','CANCELLED','REJECTED','CLOSED')
 and a.currency=s.currency and s.amount>0 and s.amount<=a.ceiling
 and a.assigned_at<=statement_timestamp() and statement_timestamp()<a.expires_at and a.revoked_at is null
 and a.assigned_to<>s.actor and a.assigned_to<>s.verified_by and a.assigned_to<>s.requested_by
 and a.assigned_to is distinct from s.requester
 and not exists(select from public.ap_settlement_clearances c where c.reservation_id=a.reservation_id)
$$;
revoke all on function public.current_ap_assignment(uuid) from public,anon;
grant execute on function public.current_ap_assignment(uuid) to authenticated;

create function public.clear_ap_assignment(p_reservation uuid,p_assignment uuid,p_matrix uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare m uuid;
begin
 if not exists(select from public.ap_review_assignments a where a.id=p_assignment
    and a.reservation_id=p_reservation and a.assigned_to=auth.uid() and a.revoked_at is null)
 then raise insufficient_privilege;end if;
 select milestone_id into strict m from public.ap_milestone_bindings where reservation_id=p_reservation;
 perform from public.payment_milestones where id=m for update;
 perform from public.ap_review_assignments where id=p_assignment and reservation_id=p_reservation
   and assigned_to=auth.uid() and revoked_at is null and expires_at>clock_timestamp() for update;
 if not found then raise insufficient_privilege;end if;
 insert into public.ap_settlement_clearances(reservation_id,decision_id,exception_request_id,reviewer,decided_at,milestone_amount,review_result)
 select s.reservation_id,a.assignment,s.exception_id,auth.uid(),clock_timestamp(),s.amount,s.review_result
 from public.current_ap_assignment(p_reservation) a join public.ap_matrix_source s on s.reservation_id=p_reservation
 where a.assignment=p_assignment and a.matrix=p_matrix and a.details=s.snapshot;
 if not found then raise exception 'Refresh settlement assignment' using errcode='23514';end if;
 return p_assignment;
end $$;
revoke all on function public.clear_ap_assignment(uuid,uuid,uuid) from public,anon;
grant execute on function public.clear_ap_assignment(uuid,uuid,uuid) to authenticated;

-- Recheck every bound line at both approval and payment, even after clearance.
create function public.enforce_ap_matrix() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare b record;
begin
 if new.status is not distinct from old.status or new.status not in ('APPROVED','PAID') then return new;end if;
 for b in select reservation_id from public.ap_milestone_bindings where milestone_id=old.id order by reservation_id loop
   perform from public.ap_review_assignments a join public.ap_settlement_clearances c
     on c.decision_id=a.id and c.reservation_id=a.reservation_id and c.reviewer=a.assigned_to
   join public.ap_matrix_source s on s.reservation_id=a.reservation_id and s.snapshot=a.expected
   where a.reservation_id=b.reservation_id and a.revoked_at is null and a.ceiling>=new.amount and a.currency=new.currency
   and c.decided_at>=a.assigned_at and c.decided_at<a.expires_at
   and (public.can_inward(a.assigned_to) or public.phase6_can_quality(a.assigned_to))
   and public.has_permission(a.assigned_to,'finance.edit') and public.has_permission(a.assigned_to,'finance.view')
   for share of a,c;
   if not found then raise exception 'Active matrix clearance required' using errcode='23514';end if;
 end loop;
 return new;
end $$;
revoke all on function public.enforce_ap_matrix() from public,anon,authenticated;
create trigger verify_ap_matrix before update on public.payment_milestones for each row execute function public.enforce_ap_matrix();
commit;
