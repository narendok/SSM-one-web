begin;
set local role authenticated;
do $$
declare n supplier_ncrs%rowtype; first_id uuid; actor uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
begin
 select * into strict n from supplier_ncrs;
 perform set_config('test.uid',actor::text,true);
 begin
   perform record_supplier_reinspection(n.id,n.updated_at,n.inspection_id,n.vendor_id,null,'T0','No response','PASS');
   raise exception 'missing response allowed';
 exception when raise_exception then if sqlerrm<>'Reconcile supplier response and rejected receipt' then raise;end if;end;
 perform record_supplier_response(n.id,n.vendor_id,n.updated_at,'8D-1','Quarantine','Seal','Reseal');
 select * into strict n from supplier_ncrs;
 perform set_config('test.uid','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
 begin
   perform record_supplier_reinspection(n.id,n.updated_at,n.inspection_id,n.vendor_id,null,'T1','Defect','FAIL');
   raise exception 'QA bypass';
 exception when insufficient_privilege then null;end;
 perform set_config('test.uid',actor::text,true);
 first_id:=record_supplier_reinspection(n.id,n.updated_at,n.inspection_id,n.vendor_id,null,'T1','Defect','FAIL');
 begin
   perform record_supplier_reinspection(n.id,n.updated_at,n.inspection_id,n.vendor_id,null,'T2','OK','PASS');
   raise exception 'stale evidence allowed';
 exception when raise_exception then if sqlerrm<>'Refresh QA evidence' then raise;end if;end;
 perform record_supplier_reinspection(n.id,n.updated_at,n.inspection_id,n.vendor_id,first_id,'T2','Seal checked','PASS');
 if (select count(*) from supplier_reinspections where reviewer=actor and ncr_id=n.id)<>2
   or exists(select from supplier_ncrs where verified_by is not null or status<>'OPEN')
   then raise exception 'Bad QA history or implicit approval';end if;
end $$;
reset role;
do $$ begin if not exists(select from inventory_lots where lot_number='L2' and quality_status='REJECTED')
 then raise exception 'Stock released without approval';end if;end $$;
commit;
