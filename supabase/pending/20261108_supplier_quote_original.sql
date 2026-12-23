-- Review only. Server checks the signed-in user's read access to the RFQ,
-- quotation and Vault file before passing the authenticated actor here.
begin;
create table public.supplier_quote_originals (
  quotation_id uuid primary key references public.quotations(id),
  rfq_id uuid not null references public.rfqs(id),
  vendor_id uuid not null references public.vendors(id),
  node_id uuid not null references public.drive_nodes(id),
  revision integer not null,
  checksum text not null,
  storage_path text not null unique,
  linked_by uuid not null,
  linked_at timestamptz not null default now(),
  unique(node_id,revision)
);
alter table public.supplier_quote_originals enable row level security;
revoke all on public.supplier_quote_originals from public,anon,authenticated;
-- Read only the pinned identity. The user must also have access to the underlying
-- quote, project, node, revision and object through their own existing policies.
grant select (quotation_id,node_id,revision,checksum,storage_path) on public.supplier_quote_originals to authenticated;
create policy read_visible_supplier_original on public.supplier_quote_originals
for select to authenticated using (
 public.has_permission(auth.uid(),'procurement.view') and public.has_permission(auth.uid(),'documents.view')
 and public.can_purchase(auth.uid())
 and exists (
  select 1 from public.quotations q join public.rfqs r on r.id=q.rfq_id
  join public.drive_nodes n on n.id=supplier_quote_originals.node_id
  where q.id=supplier_quote_originals.quotation_id
  and q.rfq_id=supplier_quote_originals.rfq_id and q.vendor_id=supplier_quote_originals.vendor_id
  and q.source_file_path=supplier_quote_originals.storage_path
  and n.node_type='FILE' and not n.is_trashed and n.storage_bucket='project-drive'
  and n.project_id is not distinct from r.project_id
  and ((n.current_version=supplier_quote_originals.revision
        and n.storage_path=supplier_quote_originals.storage_path
        and n.sha256_checksum=supplier_quote_originals.checksum)
    or (n.current_version>supplier_quote_originals.revision and exists (
       select 1 from public.drive_node_revisions h where h.node_id=n.id
       and h.version=supplier_quote_originals.revision and h.storage_path=supplier_quote_originals.storage_path
       and h.sha256_checksum=supplier_quote_originals.checksum)))
 )
);
create function public.bind_supplier_quote_original(
 p_actor uuid,p_quote uuid,p_rfq uuid,p_vendor uuid,p_node uuid,p_revision integer,p_checksum text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 q public.quotations%rowtype;
 f public.drive_nodes%rowtype;
 project uuid;
begin
 if p_actor is null or not coalesce(public.can_purchase(p_actor) and
 public.has_permission(p_actor,'procurement.view') and public.has_permission(p_actor,'procurement.edit')
 and public.has_permission(p_actor,'documents.view'),false) then
   raise exception 'Quote evidence access denied';
 end if;
 select * into strict q from public.quotations where id=p_quote and vendor_id=p_vendor and rfq_id=p_rfq
 and status='NEEDS_REVIEW' and source_file_path is null for update;
 select project_id into strict project from public.rfqs where id=q.rfq_id for share;
 perform 1 from public.rfq_vendors where rfq_id=q.rfq_id and vendor_id=q.vendor_id for share;
 if not found then raise exception 'Invitation not found'; end if;
 select * into strict f from public.drive_nodes where id=p_node and not is_trashed and node_type='FILE'
 and project_id is not distinct from project and storage_bucket='project-drive'
 and length(btrim(storage_path))>0 and file_size_bytes>0 and current_version=p_revision
 and sha256_checksum=p_checksum and sha256_checksum ~ '^[a-f0-9]{64}$'
 and coalesce(metadata->>'sales_structured_docx','false')<>'true' for share;
 perform 1 from storage.objects where bucket_id=f.storage_bucket and name=f.storage_path for share;
 if not found then raise exception 'Original file unavailable'; end if;
 insert into public.supplier_quote_originals(quotation_id,rfq_id,vendor_id,node_id,revision,checksum,storage_path,linked_by)
 values(q.id,q.rfq_id,q.vendor_id,f.id,f.current_version,f.sha256_checksum,f.storage_path,p_actor);
 update public.quotations set source_file_path=f.storage_path where id=q.id;
 if not exists(select 1 from public.quotations where id=q.id and source_file_path=f.storage_path) then
 raise exception 'Could not confirm quote original'; end if;
 return q.id;
end $$;
revoke all on function public.bind_supplier_quote_original(uuid,uuid,uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.bind_supplier_quote_original(uuid,uuid,uuid,uuid,uuid,integer,text) to service_role;
commit;
