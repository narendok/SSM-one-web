-- Disposable sourcing_to_receipt.mjs fixture only.
alter table incoming_inspections add column id uuid primary key default gen_random_uuid(),
 add column updated_at timestamptz default now(),add column disposition_by uuid,
 add column disposition_at timestamptz,add column findings text;
create table supplier_ncrs(ncr_number text unique, inspection_id uuid, grn_id uuid,vendor_id uuid,issue_summary text,created_by uuid);
create function phase6_can_quality(uuid) returns boolean language sql as $$select true$$;
grant select on incoming_inspections to service_role;
