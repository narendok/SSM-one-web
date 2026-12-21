-- Pending review only. No backfill. Reuse the complaint row as the serialization point.
begin;

create index if not exists service_return_open_complaint_idx
  on public.customer_returns(complaint_id) where status <> 'CLOSED';
create index if not exists service_return_open_claim_idx
  on public.customer_returns(warranty_claim_id) where status <> 'CLOSED';
create index if not exists service_claim_complaint_idx
  on public.customer_warranty_claims(complaint_id);

create or replace function public.check_service_closure()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.customer_warranty_claims w
    where w.complaint_id = new.id and w.eligibility_status = 'REVIEW_REQUIRED'
  ) or exists (
    select 1 from public.customer_returns r
    left join public.customer_warranty_claims w on w.id = r.warranty_claim_id
    where r.status <> 'CLOSED' and (r.complaint_id = new.id or w.complaint_id = new.id)
  ) then
    raise exception 'Complete linked returns and warranty reviews before closure.' using errcode='23514';
  end if;
  return new;
end;
$$;

-- An actual write also invalidates stale ticket reviews at repeatable read.
create or replace function public.link_pending_service_work()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ticket uuid := new.complaint_id;
  via_claim uuid;
begin
  if tg_table_name = 'customer_returns' then
    if new.status = 'CLOSED' then return new; end if;
    if new.warranty_claim_id is not null then
      select complaint_id into via_claim from public.customer_warranty_claims
        where id = new.warranty_claim_id for update;
      if not found or (ticket is not null and via_claim is distinct from ticket) then
        raise exception 'Check the linked warranty claim.' using errcode='23514';
      end if;
      ticket := coalesce(ticket, via_claim);
      new.complaint_id := ticket;
    end if;
  else
    if tg_op = 'UPDATE' and old.complaint_id is distinct from new.complaint_id
      and exists (select 1 from public.customer_returns where warranty_claim_id = new.id)
    then
      raise exception 'A warranty claim with returns cannot be reassigned.' using errcode='23514';
    end if;
    if new.eligibility_status <> 'REVIEW_REQUIRED' then return new; end if;
  end if;
  if ticket is not null then
    update public.customer_complaints set updated_at = clock_timestamp()
      where id = ticket and status <> 'CLOSED';
    if not found then
      raise exception 'Select an active complaint for follow-up work.' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.check_service_closure() from public;
revoke all on function public.link_pending_service_work() from public;

create or replace trigger check_service_closure
after update of status on public.customer_complaints
for each row when (new.status = 'CLOSED' and old.status is distinct from new.status)
execute function public.check_service_closure();

create or replace trigger link_pending_return
before insert or update of complaint_id, warranty_claim_id, status on public.customer_returns
for each row execute function public.link_pending_service_work();

create or replace trigger link_pending_claim
before insert or update of complaint_id, eligibility_status on public.customer_warranty_claims
for each row execute function public.link_pending_service_work();
commit;
