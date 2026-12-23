-- Exercise actual role boundaries and the deferred NCR at commit.
begin;
do $$
declare
  a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  q incoming_inspections%rowtype;
begin
  if has_function_privilege('authenticated','record_iqc_disposition(uuid,uuid,timestamptz,text,text,integer,integer)','execute')
    then raise exception 'client can impersonate QA'; end if;
  select i.* into strict q from incoming_inspections i join inventory_lots l using(grn_item_id) where l.lot_number='L1';
  begin perform record_iqc_disposition('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',q.id,q.updated_at,'ACCEPTED',null);
    raise exception 'permission bypass'; exception when insufficient_privilege then null; end;
  begin
    update incoming_inspections set vendor_id=gen_random_uuid() where id=q.id;
    perform record_iqc_disposition(a,q.id,q.updated_at,'ACCEPTED',null);
    raise exception 'vendor mismatch'; exception when no_data_found then null; end;
  begin
    alter table incoming_inspections disable trigger rejected_receipt_ncr;
    perform record_iqc_disposition(a,q.id,q.updated_at,'REJECTED','Broken seal');
    raise exception 'missing NCR trigger accepted';
  exception when raise_exception then if sqlerrm<>'Supplier NCR automation unavailable' then raise;end if;end;
  begin perform record_iqc_disposition(a,q.id,q.updated_at,'ACCEPTED',null,2,0);
    raise exception 'oversized sample';exception when raise_exception then if sqlerrm<>'Sample exceeds receipt quantity' then raise;end if;end;
  begin perform record_iqc_disposition(a,q.id,q.updated_at,'ACCEPTED',null,1,null);
    raise exception 'incomplete sample';exception when check_violation then null;end;
  begin perform record_iqc_disposition(a,q.id,q.updated_at,'ACCEPTED',null,1,2);
    raise exception 'invalid defects';exception when check_violation then null;end;
  perform record_iqc_disposition(a,q.id,q.updated_at,'HOLD','Verify',1,1);
  if exists(select from inventory_lots where quality_status<>'QUALITY_HOLD') then raise exception 'early release';end if;
  begin perform record_iqc_disposition(a,q.id,q.updated_at,'ACCEPTED',null);
    raise exception 'stale acceptance'; exception when sqlstate 'P0004' then null; end;
end $$;
set local role service_role;
select record_iqc_disposition('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',id,updated_at,
  case when status='HOLD' then 'ACCEPTED' else 'REJECTED' end,
  case when status='HOLD' then 'Passed' else 'Broken seal' end,
  case when status='HOLD' then 1 else 2 end,case when status='HOLD' then 0 else 1 end)
from incoming_inspections;
commit;
do $$
begin
  if (select count(*) from iqc_decisions)<>3
    or not exists(select from inventory_lots where lot_number='L1' and quality_status='AVAILABLE' and quantity_available=1)
    or not exists(select from inventory_lots where lot_number='L2' and quality_status='REJECTED' and quantity_available=2)
    or (select count(*) from supplier_ncrs)<>1
    or not exists(select from supplier_ncrs n join incoming_inspections q on n.inspection_id=q.id
      join inventory_lots l on l.grn_item_id=q.grn_item_id where l.lot_number='L2' and n.grn_id=q.grn_id
      and n.vendor_id=q.vendor_id and n.issue_summary='Broken seal' and n.created_by=q.disposition_by)
    then raise exception 'Disposition or NCR mismatch';end if;
  begin perform record_iqc_disposition(disposition_by,id,updated_at,'ACCEPTED',null) from incoming_inspections where status='REJECTED';
    raise exception 'reopened rejection';exception when sqlstate 'P0004' then null;end;
end $$;
