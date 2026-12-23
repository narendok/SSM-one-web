begin;
insert into departments values('QA',true,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaad');
update vendors set name='Supplier A';
set local role authenticated;
do $$
declare n supplier_ncrs%rowtype; report uuid; m record; month_start date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 select * into strict n from supplier_ncrs;
 select id into strict report from supplier_reinspections where outcome='PASS';
 perform set_config('test.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
 begin perform verify_supplier_action(n.id,n.updated_at,report);raise exception 'nonlead approved';exception when insufficient_privilege then null;end;
 begin perform supplier_month_metrics(month_start);raise exception 'nonlead report';exception when insufficient_privilege then null;end;
 perform set_config('test.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaad',true);
 if not can_verify_supplier_action(n.id,report) then raise exception 'lead denied';end if;
 begin perform verify_supplier_action(n.id,n.updated_at,gen_random_uuid());raise exception 'wrong report';exception when raise_exception then
 if sqlerrm<>'Independent review of latest pass required' then raise;end if;end;
 perform verify_supplier_action(n.id,n.updated_at,report);
 begin perform verify_supplier_action(n.id,n.updated_at,report);raise exception 'double verification';exception when no_data_found then null;end;
 select * into strict m from supplier_month_metrics(month_start);
 if m.measured<>2 or m.inspected<>3 or m.defective<>1 then raise exception 'Sample totals include holds or omit measured zero %',m;end if;
 if (m.receipts,m.dated,m.on_time,m.lots,m.accepted,m.rejected,m.claims,m.responded,m.within_sla,m.overdue,m.verified)
 is distinct from (2::bigint,2::bigint,2::bigint,2::bigint,1::bigint,1::bigint,1::bigint,1::bigint,1::bigint,0::bigint,1::bigint)
 then raise exception 'Bad scorecard %',m;end if;
 if exists(select from supplier_month_metrics((month_start-interval '1 month')::date)) then raise exception 'period leaked';end if;
end $$;
reset role;
-- Simulate a legacy decision without measured units for the second read.
update iqc_decisions set inspected=null,defective=null where outcome='REJECTED';
update supplier_ncrs set response_due_date=(now() at time zone 'UTC')::date-1;
set local role authenticated;
do $$
declare m record;
begin
 perform set_config('test.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab',true);
 select * into strict m from supplier_month_metrics(date_trunc('month',now() at time zone 'UTC')::date);
 if m.measured<>1 or m.inspected<>1 or m.defective<>0 or m.rejected<>1 then raise exception 'Missing sample treated as measured';end if;
 if m.within_sla<>0 or m.responded<>1 or m.overdue<>0 then raise exception 'Late response misclassified';end if;
end $$;
reset role;
do $$ begin if not exists(select from inventory_lots where lot_number='L2' and quality_status='REJECTED')
 then raise exception 'Verification released stock';end if;end $$;
commit;
