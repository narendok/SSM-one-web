-- Pending after 20261005_client_requirement_intake and 20261222_sales_intake_groups.
begin;
create or replace function public.client_intake_groups(p_opportunity_id uuid, p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null
    or public.external_requirement_scope_allows(p_opportunity_id, p_customer_id) is not true
    or not exists (
      select 1 from public.external_parties p
      join public.sales_opportunities o on o.customer_id = p.customer_id
      where p.id = public.external_current_party_id()
        and p.customer_id = p_customer_id and o.id = p_opportunity_id
    )
  then raise exception 'Active client requirement scope required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_build_object('revision',revision,'groups',group_ids)
    from public.sales_intake_revisions where published_at is not null
    order by revision desc limit 1
  ), '{"revision":0,"groups":[1,2,3,4,5,6,7]}'::jsonb);
end $$;
revoke all on function public.client_intake_groups(uuid,uuid) from public, anon;
grant execute on function public.client_intake_groups(uuid,uuid) to authenticated;
commit;
