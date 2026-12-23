-- Disposable fixture after supplier_quote_decisions.sql
alter table rfqs add column purchase_request_id uuid;
create table purchase_requests(id uuid,project_id uuid,status text);
insert into purchase_requests select gen_random_uuid(),project_id,'APPROVED' from rfqs;
update rfqs set purchase_request_id=(select id from purchase_requests);
create table purchase_orders(id uuid primary key default gen_random_uuid(),po_number text,status text,created_by uuid,vendor_id uuid,currency text,source_request_id uuid,project_id uuid,expected_delivery_date date,original_delivery_date date,tax_amount numeric,total_amount numeric,notes text);
create table purchase_order_items(id uuid default gen_random_uuid(),quantity_received numeric default 0,po_id uuid,component_id uuid,mpn text,description text,quantity_ordered numeric,unit_cost numeric);
create function public.next_business_number(text,text,text) returns text language sql as 'select ''HLPL-PO-2026-0001''';
-- APPLY CONTRACT HERE
do $$
declare q uuid:=(select id from quotations); result uuid;
begin
 update quotation_items set unit_price=12;
 begin perform draft_supplier_order(q,current_date,0); raise exception 'changed price accepted';
 exception when raise_exception then if sqlerrm<>'Approved quote changed' then raise; end if;end;
 update quotation_items set unit_price=10;
 update vendors set is_active=false;
 begin perform draft_supplier_order(q,current_date,0); raise exception 'inactive supplier';
 exception when raise_exception then if sqlerrm<>'Recheck supplier eligibility' then raise; end if;end;
 update vendors set is_active=true;
 update purchase_requests set status='REJECTED';
 begin perform draft_supplier_order(q,current_date,0); raise exception 'revoked PR';
 exception when raise_exception then if sqlerrm<>'Recheck approved request' then raise; end if;end;
 update purchase_requests set status='APPROVED';
end $$;
set role authenticated;
select draft_supplier_order((select id from quotations),current_date+10,3);
select draft_supplier_order((select id from quotations),current_date+10,3);
reset role;
do $$ begin
 if (select count(*) from purchase_orders)<>1 or (select count(*) from purchase_order_items)<>1 or not exists(
 select 1 from purchase_orders p join supplier_quote_orders b on b.po_id=p.id join quotations q on q.id=b.quotation_id join rfqs r on r.id=b.rfq_id
 where p.vendor_id=q.vendor_id and p.status='DRAFT' and p.total_amount=23 and p.source_request_id=r.purchase_request_id and p.project_id=r.project_id)
 then raise exception 'Incorrect PO draft';end if;
end $$;
do $$ begin
 begin update purchase_order_items set unit_cost=1; raise exception 'line edited';
 exception when raise_exception then if sqlerrm<>'Approved order lines locked' then raise;end if;end;
 begin delete from purchase_order_items;raise exception 'line deleted';
 exception when raise_exception then if sqlerrm<>'Approved order lines locked' then raise;end if;end;
 begin update purchase_orders set total_amount=0;raise exception 'header edited';
 exception when raise_exception then if sqlerrm<>'Approved order terms locked' then raise;end if;end;
 update purchase_order_items set quantity_received=1;
end $$;
