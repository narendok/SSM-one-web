-- Disposable database only. Insert the pending contract at the marker.
create role authenticated;
create role anon;
create role service_role;
create schema storage;
create table storage.objects(bucket_id text,name text);
create table public.rfqs(id uuid primary key,project_id uuid);
create table public.vendors(id uuid primary key);
create table public.rfq_vendors(rfq_id uuid,vendor_id uuid);
create table public.quotations(id uuid primary key,rfq_id uuid,vendor_id uuid,status text,source_file_path text);
create table public.drive_nodes(id uuid primary key, project_id uuid, node_type text, is_trashed boolean,
 storage_bucket text, storage_path text, file_size_bytes int, current_version int, sha256_checksum text, metadata jsonb);
create function public.can_purchase(uuid) returns boolean language sql as 'select true';
create function public.has_permission(uuid,text) returns boolean language sql as 'select $1 is not null and $1::text like ''a%''';
-- APPLY CONTRACT HERE
do $$
declare
 a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 q uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); n uuid:=gen_random_uuid();
 c text:=repeat('e',64);
begin
 if has_function_privilege('authenticated','public.bind_supplier_quote_original(uuid,uuid,uuid,uuid,uuid,integer,text)','execute') then raise exception 'client grant'; end if;
 insert into rfqs values(r,a);
 insert into vendors values(v);
 insert into rfq_vendors values(r,v);
 insert into quotations values(q,r,v,'NEEDS_REVIEW',null);
 insert into drive_nodes values(n,b,'FILE',false,'project-drive','p',10,1,c,'{}');
 begin perform bind_supplier_quote_original(a,q,r,v,n,1,c);raise exception 'wrong project';exception when no_data_found then null;end;
 update drive_nodes set project_id=a;
 begin perform bind_supplier_quote_original(a,q,r,v,n,1,c);raise exception 'missing file';exception when raise_exception then if sqlerrm<>'Original file unavailable' then raise;end if;end;
 insert into storage.objects values('project-drive','p');
 begin perform bind_supplier_quote_original(b,q,r,v,n,1,c);raise exception 'access';exception when raise_exception then if sqlerrm<>'Quote evidence access denied' then raise;end if;end;
 begin perform bind_supplier_quote_original(a,q,r,v,n,2,c);raise exception 'wrong revision';exception when no_data_found then null;end;
 perform bind_supplier_quote_original(a,q,r,v,n,1,c);
 begin perform bind_supplier_quote_original(a,q,r,v,n,1,c);raise exception 'double link';exception when no_data_found then null;end;
 if (select count(*) from supplier_quote_originals where quotation_id=q and linked_by=a and checksum=c and revision=1)<>1 or
 (select source_file_path from quotations where id=q) is distinct from 'p' then raise exception 'missing evidence';end if;
end $$;
