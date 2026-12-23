-- Run after the disposable supplier_quote_original.sql fixture and its checks.
alter table quotations add column quotation_number text default 'Q-1',add column currency text default 'INR', add column payment_terms text, add column valid_until date, add column reviewed_at timestamptz, add column reviewed_by uuid, add column review_notes text;
alter table vendors add column is_active boolean default true, add column supplier_status text default 'APPROVED';
alter table rfq_vendors add column status text default 'SENT';
alter table rfqs add column status text default 'SENT';
create table departments(is_active boolean,code text,department_lead_user_id uuid);
create table quotation_items(id uuid,quotation_id uuid,unit_price numeric,quantity numeric default 2, component_id uuid, mpn text default 'M1', description text, moq numeric);
insert into quotation_items(id,quotation_id,unit_price) select gen_random_uuid(),id,10 from quotations;
update drive_nodes set is_trashed=false;
insert into departments values(true,'PROC','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),(true,'FIN','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),(true,'FIN','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab');
-- APPLY CONTRACT HERE
set role authenticated;
do $$
declare
 q uuid:=(select id from quotations);
 s jsonb;
begin
 s:=supplier_quote_review(q);
 if s->>'subtotal' is distinct from '20' then raise exception 'incorrect subtotal'; end if; if s->>'allowed' is distinct from 'RECOMMEND' then raise exception 'recommendation missing';end if;
 begin perform supplier_quote_review(q,'FIN','skip',0,s->>'version'); raise exception 'skip accepted';
 exception when raise_exception then if sqlerrm<>'Review changed or authority missing' then raise; end if;end;
 perform supplier_quote_review(q,'RECOMMEND','price',0,s->>'version');
 begin perform supplier_quote_review(q,'PUR','stale',0,s->>'version');raise exception 'stale accepted';
 exception when raise_exception then if sqlerrm<>'Review changed or authority missing' then raise; end if;end;
 s:=supplier_quote_review(q);
 perform supplier_quote_review(q,'PUR','checked',(s->>'event')::bigint,s->>'version');
 s:=supplier_quote_review(q);
 if s->>'stage'<>'FIN' or s->>'allowed' is not null then raise exception 'same lead accepted';end if;
end $$;
reset role;
-- NEXT TRANSACTION
begin;
update quotation_items set unit_price=11;
do $$ begin if supplier_quote_review((select id from quotations))->>'stage'<>'RECOMMEND' then raise exception 'price change missed'; end if;end $$;
rollback;
-- NEXT TRANSACTION
set test.uid='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaab';
set role authenticated;
do $$
declare q uuid:=(select id from quotations);s jsonb:=supplier_quote_review(q);
begin
 if s->>'recommendation'<>'price' or s->>'previous'<>'checked' then raise exception 'context missing';end if;
 perform supplier_quote_review(q,'FIN','terms verified',(s->>'event')::bigint,s->>'version');
 if not exists(select 1 from quotations where status='CONFIRMED' and reviewed_by=auth.uid()) then raise exception 'no confirmation';end if;
end $$;
reset role;
