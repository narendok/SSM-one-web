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

create table public.material_return_selections (
  request_key uuid primary key,
  assignment_id uuid not null,
  lot_id uuid not null,
  actor uuid not null,
  quantity integer not null check (quantity > 0),
  foreign key (assignment_id,lot_id) references public.material_issue_lots
);
alter table public.material_return_selections enable row level security;
revoke all on public.material_return_selections from public, anon, authenticated;

create function public.track_material_issue_lots() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  chosen uuid;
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
    select s.lot_id into chosen from public.material_return_selections s
      join public.material_returns m using (request_key, assignment_id, quantity)
      where s.assignment_id = old.id and s.quantity = remaining and s.actor = auth.uid()
        and s.request_key = nullif(current_setting('ssm.return_key',true),'')::uuid
        and m.returned_by = s.actor and exists (select from public.inventory_transaction_requests j where j.request_key=s.request_key and j.completed_at is null);
    if chosen is null and remaining < old.quantity - old.quantity_returned and
       (select count(*) from public.material_issue_lots where assignment_id = old.id and issued > credited) > 1 then
      raise exception 'Select the returned lot before a partial multi-lot return';
    end if;
    for r in select a.lot_id, a.issued - a.credited as outstanding
      from public.material_issue_lots a join public.inventory_lots l on l.id = a.lot_id
      where a.assignment_id = old.id and a.issued > a.credited and (chosen is null or a.lot_id = chosen)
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

create function public.material_return_options(_assignment_id uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',a.lot_id,'label',l.lot_number,
    'outstanding',a.issued-a.credited) order by a.lot_id),'[]'::jsonb)
  from public.material_issue_lots a join public.inventory_lots l on l.id=a.lot_id
  where a.assignment_id=_assignment_id and a.issued>a.credited and auth.uid() is not null
    and (public.has_any_permission(auth.uid(),array['inventory.manage','procurement.manage'])
      or public.has_role(auth.uid(),'admin'))
$$;

create function public.post_selected_lot_return(_assignment_id uuid, _quantity integer, _idempotency_key uuid, _lot_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  receipt jsonb;
  prior public.material_return_selections;
begin
  if auth.uid() is null or not coalesce(public.has_any_permission(auth.uid(),array['inventory.manage','procurement.manage'])
      or public.has_role(auth.uid(),'admin'),false) then raise exception 'Not allowed to return material'; end if;
  perform 1 from public.assignments where id=_assignment_id for update;
  select * into prior from public.material_return_selections where request_key=_idempotency_key;
  if found then
    if (prior.actor,prior.assignment_id,prior.lot_id,prior.quantity) is distinct from
       (auth.uid(),_assignment_id,_lot_id,_quantity) then raise exception 'Return request changed'; end if;
  else
    if exists(select from public.inventory_transaction_requests where request_key=_idempotency_key)
      or not exists(select from public.material_issue_lots where assignment_id=_assignment_id
        and lot_id=_lot_id and issued-credited>=_quantity) then raise exception 'Check request and outstanding lot balance'; end if;
    insert into public.material_return_selections values(_idempotency_key,_assignment_id,_lot_id,auth.uid(),_quantity);
  end if;
  perform set_config('ssm.return_key',_idempotency_key::text,true);
  receipt:=public.post_material_return(_assignment_id,_quantity,_idempotency_key);
  perform set_config('ssm.return_key','',true);
  return receipt;
end $$;
revoke all on function public.material_return_options(uuid),public.post_selected_lot_return(uuid,integer,uuid,uuid) from public,anon;
grant execute on function public.material_return_options(uuid),public.post_selected_lot_return(uuid,integer,uuid,uuid) to authenticated;
commit;
