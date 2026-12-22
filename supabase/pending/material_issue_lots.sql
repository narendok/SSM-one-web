-- Pending only. Review existing triggers, legacy balances and lot rotation before activation.
-- Existing RPCs lock bins first and insert assignments after decrementing physical stock.
begin;
create table public.material_issue_lots (
  assignment_id uuid references public.assignments(id) not null,
  lot_id uuid references public.inventory_lots(id) not null,
  issued integer not null check (issued > 0),
  credited integer not null default 0 check (credited between 0 and issued),
  primary key (assignment_id, lot_id)
);
alter table public.material_issue_lots enable row level security;
revoke all on public.material_issue_lots from public, anon, authenticated;

create function public.track_material_issue_lots() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  remaining integer;
  portion integer;
  balance integer;
  blocked bigint;
  r record;
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.material_issues where assignment_batch_id = new.batch_id) then
      return new;
    end if;
    remaining := new.quantity;
    select quantity into strict balance from public.locations
      where id = new.location_id and component_id = new.component_id for update;
    perform id from public.inventory_lots where component_id = new.component_id
      and (location_id = new.location_id or location_id is null) order by id for update;
    select coalesce(sum(quantity_available),0) into blocked from public.inventory_lots
      where component_id = new.component_id and location_id = new.location_id
      and quality_status is distinct from 'AVAILABLE';
    if balance < blocked or exists (
      select 1 from public.inventory_lots where component_id = new.component_id
      and location_id is null and quality_status is distinct from 'AVAILABLE' and quantity_available > 0
    ) then raise exception 'Unresolved QC hold at issue location'; end if;
    -- Earliest expiry first, then receipt time. Expired lots never supply a new issue.
    for r in select id, quantity_available from public.inventory_lots
      where component_id = new.component_id and location_id = new.location_id
        and quality_status = 'AVAILABLE' and quantity_available > 0
        and (expiry_date is null or expiry_date >= current_date)
      order by expiry_date nulls last, created_at, id
    loop
      portion := least(remaining,r.quantity_available);
      update public.inventory_lots set quantity_available = quantity_available - portion where id = r.id;
      insert into public.material_issue_lots(assignment_id,lot_id,issued) values(new.id,r.id,portion);
      remaining := remaining - portion;
      exit when remaining = 0;
    end loop;
    if remaining <> 0 then raise exception 'Insufficient released stock in issue bin'; end if;
  else
    if not exists (select 1 from public.material_issue_lots where assignment_id = old.id) then
      return new; -- Pre-activation assignment: preserve existing physical return only.
    end if;
    remaining := new.quantity_returned - old.quantity_returned;
    if remaining is null or remaining < 0 then raise exception 'Invalid lot return'; end if;
    if remaining = 0 then return new; end if;
    -- The current return RPC has no lot selector. Never guess a partial split.
    if remaining < old.quantity - old.quantity_returned and
       (select count(*) from public.material_issue_lots where assignment_id = old.id and issued > credited) > 1 then
      raise exception 'Select the returned lot before a partial multi-lot return';
    end if;
    for r in select a.lot_id, a.issued - a.credited as outstanding
      from public.material_issue_lots a join public.inventory_lots l on l.id = a.lot_id
      where a.assignment_id = old.id and a.issued > a.credited
        and l.component_id = old.component_id and l.location_id = old.location_id
      order by a.lot_id for update of a,l
    loop
      portion := least(remaining,r.outstanding);
      update public.inventory_lots set quantity_available = quantity_available + portion
        where id = r.lot_id and quantity_available + portion <= quantity_received;
      if not found then raise exception 'Reconcile lot before return'; end if;
      update public.material_issue_lots set credited = credited + portion
        where assignment_id = old.id and lot_id = r.lot_id;
      remaining := remaining - portion;
      exit when remaining = 0;
    end loop;
    if remaining <> 0 then raise exception 'Return does not match allocated lots'; end if;
  end if;
  return new;
end $$;
revoke all on function public.track_material_issue_lots() from public, anon, authenticated;
create trigger track_material_issue_lots after insert or update of quantity_returned on public.assignments
for each row execute function public.track_material_issue_lots();
commit;
