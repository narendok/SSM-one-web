begin;
do $$
declare v uuid; g uuid; qa uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaad'; pur uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab';
 i uuid; claim uuid; j int;
begin
 if has_function_privilege('authenticated','notify_overdue_scar()','execute') or has_table_privilege('authenticated','outstanding_supplier_claims','select')
 then raise exception 'internal job exposed';end if;
 select vendor_id,grn_id into strict v,g from supplier_ncrs;
 insert into employees(id,user_id,employment_status) values(qa,qa,'ACTIVE'),(pur,pur,'INACTIVE');
 update supplier_ncrs set created_at=statement_timestamp()-interval '12 days';
 for j in 1..3 loop
   insert into incoming_inspections(vendor_id,grn_id,status) values(v,g,'REJECTED') returning id into i;
   insert into supplier_ncrs(inspection_id,grn_id,vendor_id,created_at,ncr_number)
     values(i,g,v,statement_timestamp()-case when j=1 then interval '168 hours' else interval '169 hours' end,'N'||j) returning id into claim;
 end loop;
 if notify_overdue_scar()<>2 or exists(select from notifications where event_key like 'scar-overdue:%' and user_id<>qa)
 then raise exception 'age, active recipient or completion check failed';end if;
 update employees set employment_status='ACTIVE' where user_id=pur;
 if notify_overdue_scar()<>2 then raise exception 'purchase reminder missing';end if;
 if notify_overdue_scar()<>0 then raise exception 'duplicate reminder';end if;
 if (select count(*) from notifications where event_key like 'scar-overdue:%' and target_url='/procurement/supplier-quality?grn='||g::text)<>4
 then raise exception 'wrong links';end if;
 perform set_config('test.uid','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
 begin perform supplier_review_flags(array[v]);raise exception 'permission bypass';exception when insufficient_privilege then null;end;
 perform set_config('test.uid',pur::text,true);
 if (select open_count from supplier_review_flags(array[v])) is distinct from 2::bigint then raise exception 'missing flag';end if;
 begin perform supplier_review_flags(array_fill(v,array[101]));raise exception 'oversize request';
 exception when raise_exception then if sqlerrm<>'Maximum 100 suppliers per page' then raise;end if;end;
 if exists(select from supplier_review_flags(array[gen_random_uuid()])) then raise exception 'unrelated flag';end if;
 perform record_supplier_response(claim,v,(select updated_at from supplier_ncrs where id=claim),'8D','Hold','Defect','Correct');
 insert into employees(id,user_id,employment_status) values(gen_random_uuid(),'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaf','ACTIVE');
 update departments set department_lead_user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaf' where code='QA';
 if notify_overdue_scar()<>1 then raise exception 'replacement should get only outstanding claim';end if;
 if exists(select from supplier_review_flags(array[v])) then raise exception 'stale vendor flag';end if;
end $$;
rollback;
