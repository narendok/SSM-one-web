-- Disposable sourcing_to_receipt.mjs fixture only.
alter table incoming_inspections add column id uuid primary key default gen_random_uuid(),
 add column updated_at timestamptz default now(),add column disposition_by uuid,
 add column disposition_at timestamptz,add column findings text;
create table supplier_ncrs(ncr_number text unique, inspection_id uuid, grn_id uuid,vendor_id uuid,issue_summary text,created_by uuid);
create function phase6_can_quality(uuid) returns boolean language sql as $$select true$$;
grant select on incoming_inspections to service_role;
alter table supplier_ncrs add column id uuid primary key default gen_random_uuid(),
 add column updated_at timestamptz default clock_timestamp(), add column verified_at timestamptz,
 add column verified_by uuid, add column status text default 'OPEN', add column root_cause text,add column corrective_action text;
grant select on supplier_ncrs to authenticated;
