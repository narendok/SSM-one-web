-- Disposable PostgreSQL only. Use the repository RPC bodies and isolated auth/numbering fixtures.
do $$ begin if current_user <> 'lot_test' then raise exception 'Local fixture only'; end if; end $$;
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function has_any_permission(uuid,text[]) returns boolean language sql as $$select true$$;
create function has_role(uuid,text) returns boolean language sql as $$select false$$;
create function next_document_number(text) returns text language sql as $$select $1 || gen_random_uuid()$$;
create table inventory_transaction_requests(request_key uuid primary key,transaction_type text,requested_by uuid,payload_hash text,result jsonb,completed_at timestamp);
create function inventory_payload_hash(jsonb) returns text language sql as $$select $1::text$$;
create function inventory_request_result(uuid,text,jsonb) returns jsonb language sql as $$select result from inventory_transaction_requests where request_key=$1 and transaction_type=$2 and payload_hash=$3::text$$;
create table locations(id uuid primary key, component_id uuid, quantity int);
create table rd_members(id uuid,name text,active boolean);
create table assignment_batches(id uuid default gen_random_uuid(),assignee_id uuid, project_id uuid, notes text, created_by uuid);
create table material_issues(id uuid default gen_random_uuid(),issue_number text, request_key uuid, assignment_batch_id uuid, assignee_id uuid,project_id uuid,project_name text,notes text,issued_by uuid);
create table assignments(id uuid primary key default gen_random_uuid(),component_id uuid,location_id uuid,quantity int,quantity_returned int,assignee_id uuid,assigned_by uuid,batch_id uuid,project_id uuid,project_name text,notes text,status text,returned_at timestamp);
create table material_returns(id uuid default gen_random_uuid(),return_number text, request_key uuid, assignment_id uuid, quantity int, returned_by uuid);
create table stock_history(component_id uuid,location_id uuid,delta int,action text,note text,user_id uuid);
create table inventory_lots(lot_number text,id uuid primary key default gen_random_uuid(),component_id uuid,location_id uuid,quantity_available int,quantity_received int,quality_status text,expiry_date date,created_at timestamp default now());
\ir ../../migrations/20260927152353_117edd51-dd13-4550-be4c-bdcb18a7d4e0.sql
\ir ../material_issue_lots.sql
do $$
declare
  c uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); k uuid:=gen_random_uuid();
  chosen uuid; a uuid; receipt jsonb; items jsonb; rejected boolean:=false;
begin
  insert into rd_members values(auth.uid(),'Demo',true);
  insert into locations values(b,c,30);
  insert into inventory_lots(component_id,location_id,quantity_available,quantity_received,quality_status,expiry_date)
    values(c,b,2,2,'AVAILABLE',current_date+1),(c,b,4,4,'AVAILABLE',null),
      (c,b,10,10,'QUALITY_HOLD',null),(c,b,14,14,'AVAILABLE',current_date-1);
  items:=jsonb_build_array(jsonb_build_object('component_id',c,'location_id',b,'quantity',4));
  begin
    perform post_material_issue(auth.uid(),null,null,null,items||items,k);
  exception when raise_exception then
    if sqlerrm <> 'Insufficient released stock in issue bin' then raise; end if;
    rejected:=true;
  end;
  assert rejected and not exists(select from assignments) and (select quantity from locations)=30;
  receipt:=post_material_issue(auth.uid(),null,null,null,items,k);
  assert receipt=post_material_issue(auth.uid(),null,null,null,items,k);
  assert (select count(*) from material_issue_lots)=2 and (select quantity from locations)=26;
  assert (select quantity_available from inventory_lots where expiry_date=current_date+1)=0;
  select id into strict a from assignments;
  k:=gen_random_uuid();
  rejected:=false;
  begin
    perform post_material_return(a,1,k);
  exception when raise_exception then
    if sqlerrm <> 'Select the returned lot before a partial multi-lot return' then raise; end if;
    rejected:=true;
  end;
  assert rejected and (select quantity from locations)=26;
  assert jsonb_array_length(material_return_options(a))=2;
  select id into strict chosen from inventory_lots where expiry_date=current_date+1;
  receipt:=post_selected_lot_return(a,1,k,chosen);
  assert receipt=post_selected_lot_return(a,1,k,chosen);
  assert (select credited from material_issue_lots where lot_id=chosen)=1;
  begin
    perform post_selected_lot_return(a,1,k,gen_random_uuid());
    raise exception 'Unexpected replay';
  exception when raise_exception then if sqlerrm <> 'Return request changed' then raise; end if; end;
  perform post_material_return(a,3,gen_random_uuid());
  items:=jsonb_set(items,'{0,quantity}','2');
  perform post_material_issue(auth.uid(),null,null,null,items,gen_random_uuid());
  select id into strict a from assignments where quantity=2;
  k:=gen_random_uuid();
  receipt:=post_material_return(a,1,k);
  assert receipt=post_material_return(a,1,k);
  assert (select sum(credited) from material_issue_lots where assignment_id=a)=1;
  perform post_material_return(a,1,gen_random_uuid());
  assert (select quantity from locations)=30;
  assert not exists(select from inventory_lots where quantity_available<>quantity_received);
  raise notice 'PASS: bundle rollback, expiry, hold, issue and return replay, partial and full restoration';
end $$;
