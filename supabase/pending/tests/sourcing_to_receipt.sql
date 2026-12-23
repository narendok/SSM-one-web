-- Only in the in-memory sourcing_to_receipt.mjs harness. No external services.
create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function can_inward(uuid) returns boolean language sql as $$select true$$;
create function next_document_number(text) returns text language sql as $$select gen_random_uuid()::text$$;
drop function next_business_number(text,text,text);
create function next_business_number(_entity_type text,_department_code text,_other text default null) returns text language sql as $$
select case when $1='purchase_order' then 'HLPL-PO-2026-0001' else $1||gen_random_uuid()::text end$$;
create schema storage;
create table storage.objects(bucket_id text,name text);
create table drive_nodes(id uuid primary key,project_id uuid,node_type text,is_trashed bool,storage_bucket text,storage_path text,file_size_bytes integer,current_version integer,sha256_checksum text,metadata jsonb);
create table drive_node_revisions(node_id uuid,version integer,storage_path text,sha256_checksum text);
alter table quotations add column source_file_path text,add column reviewed_by uuid,add column reviewed_at timestamptz,add column review_notes text;
alter table quotation_items add column id uuid default gen_random_uuid();
create table departments(code text,is_active bool,department_lead_user_id uuid);
create table employees(id uuid,user_id uuid,employment_status text,display_name text,employee_code text);
create table projects(id uuid,project_manager_employee_id uuid);
create table notifications(user_id uuid,category text,title text,body text,target_url text,target_entity_type text,target_entity_id uuid,event_key text);
create unique index once_per_user on notifications(user_id,event_key) where event_key is not null;
create table purchase_orders(id uuid primary key default gen_random_uuid(),po_number text,status text,created_by uuid,vendor_id uuid,currency text,source_request_id uuid,project_id uuid,expected_delivery_date date,original_delivery_date date,tax_amount numeric,total_amount numeric,notes text,approved_at timestamptz,approved_by uuid,sent_at timestamptz,sent_by uuid,sent_to text);
create table purchase_order_items(id uuid primary key default gen_random_uuid(),quantity_received int default 0,quantity_rejected int default 0,short_closed bool default false,po_id uuid,component_id uuid,mpn text,description text,quantity_ordered int,unit_cost numeric);
create table categories(id uuid default gen_random_uuid(),slug text);
create table components(id uuid primary key default gen_random_uuid(),category_id uuid,name text,part_number text,manufacturer text,value text,cost numeric,low_stock_threshold int,needs_review bool);
-- APPLY CONTRACT HERE
do $$
declare
 buyer uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; lead_id uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab';
 fin uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaac'; project uuid:=gen_random_uuid(); pr uuid:=gen_random_uuid();
 vendor uuid:=gen_random_uuid(); node uuid:=gen_random_uuid(); rfq uuid; q uuid; po uuid; l uuid; part uuid; other uuid;
 s jsonb; day date:=(now() at time zone 'Asia/Kolkata')::date+2; request uuid:=gen_random_uuid(); items jsonb; receipt jsonb;
begin
 insert into departments values('PROC',true,lead_id),('FIN',true,fin);
 insert into employees values(buyer,buyer,'ACTIVE','Buyer','1');
 insert into vendors values(vendor,true,'APPROVED');
 insert into purchase_requests values(pr,project,'APPROVED');
 rfq:=save_supplier_sourcing(buyer,gen_random_uuid(),'RFQ',jsonb_build_object('_vendor_ids',jsonb_build_array(vendor),'_purchase_request_id',pr,'_project_id',project));
 q:=save_supplier_sourcing(buyer,gen_random_uuid(),'QUOTE',jsonb_build_object('_vendor_id',vendor,'_rfq_id',rfq,'_currency','INR','_items','[{"mpn":"M1","unit_price":10,"quantity":1},{"mpn":"M2","unit_price":5,"quantity":2}]'::jsonb));
 insert into drive_nodes values(node,project,'FILE',false,'project-drive','quote.pdf',12,1,repeat('e',64),'{}');
 insert into storage.objects values('project-drive','quote.pdf');
 perform bind_supplier_quote_original(buyer,q,rfq,vendor,node,1,repeat('e',64));
 foreach part in array array[buyer,lead_id,fin] loop
 perform set_config('test.uid',part::text,true);
 s:=supplier_quote_review(q);
 perform supplier_quote_review(q,s->>'allowed','reviewed',(s->>'event')::bigint,s->>'version');
 end loop;
 perform set_config('test.uid',buyer::text,true);
 po:=draft_supplier_order(q,day,3);
 select id into strict l from purchase_order_items where po_id=po and mpn='M1';
 begin perform create_grn(po,'INV',null,null,'[{}]',request);raise exception 'draft received';
 exception when raise_exception then if sqlerrm<>'Purchase order not found' then raise;end if;end;
 perform set_config('test.uid',lead_id::text,true);
 perform release_supplier_order(po,day,23);
 perform record_purchase_dispatch(buyer,po,'vendor@example.invalid',null,'MANUAL');
 if notify_po_delivery()<>1 then raise exception 'delivery reminder missing';end if;
 insert into categories(slug)values('uncategorized');
 insert into components(part_number) values('wrong') returning id into other;
 begin perform bind_inward_component(l,'M1',other);raise exception 'wrong part';exception when no_data_found then null;end;
 part:=bind_inward_component(l,'M1');
 if bind_inward_component(l,'M1')<>part then raise exception 'duplicate part';end if;
 begin update purchase_order_items set component_id=other where id=l;raise exception 'changed part';
 exception when raise_exception then if sqlerrm<>'Approved order lines locked' then raise;end if;end;
 items:=jsonb_build_array(jsonb_build_object('po_item_id',l,'component_id',part,'quantity',1,'location_label','Bin 1','lot_number','L1'));
 receipt:=create_grn(po,'INV',null,null,items,request);
 if receipt->>'po_status' is distinct from 'PARTIALLY_RECEIVED' or receipt<>create_grn(po,'INV',null,null,items,request)
 then raise exception 'Partial receipt failure';end if;
 select id into strict l from purchase_order_items where po_id=po and mpn='M2';
 insert into components(part_number) values('M2') returning id into other;
 begin perform bind_inward_component(l,'M2');raise exception 'duplicate allowed';exception when raise_exception then if sqlerrm<>'Select existing inventory part' then raise;end if;end;
 part:=bind_inward_component(l,'M2',other);
 if part<>other then raise exception 'existing MPN not reused';end if;
 request:=gen_random_uuid();
 items:=jsonb_build_array(jsonb_build_object('po_item_id',l,'component_id',part,'quantity',2,'location_label','Bin 2','lot_number','L2'));
 receipt:=create_grn(po,'INV',null,null,items,request);
 if (select count(*) from goods_receipt_notes)<>2 or (select count(*) from incoming_inspections)<>2 or receipt->>'po_status' is distinct from 'RECEIVED' or receipt<>create_grn(po,'INV',null,null,items,request)
 or (select count(*) from incoming_inspections where grn_id=(receipt->>'grn_id')::uuid)<>1
 or not exists(select 1 from inventory_lots where component_id=part and quality_status='QUALITY_HOLD')
 then raise exception 'GRN or IQC failure';end if;
end $$;
