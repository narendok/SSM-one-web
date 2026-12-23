begin;
grant usage on schema auth to authenticated;
grant select on incoming_inspections,purchase_orders,purchase_order_items,goods_receipt_notes,goods_receipt_items to authenticated;
set local role authenticated;
do $$
declare h record; req uuid:=gen_random_uuid(); reservation uuid;
begin
 perform set_config('test.uid','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
 begin perform pending_ap_receipts();raise exception 'finance denied test failed';exception when insufficient_privilege then null;end;
 perform set_config('test.uid','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaac',true);
 select * into strict h from pending_ap_receipts();
 if h.lot_number<>'L1' or h.remaining<>1 or h.mpn<>'M1' or h.grn_id is null or exists(select from pending_ap_receipts(1))
 then raise exception 'wrong AP handoff';end if;
 begin delete from ap_iqc_handoffs;raise exception 'mutable AP link';exception when insufficient_privilege then null;end;
 begin perform reserve_ap_receipt(gen_random_uuid(),h.po_id,(select id from goods_receipt_items where lot_number='L2'),'INV',1,5,'INR');
 raise exception 'rejected lot reserved';exception when no_data_found then null;end;
 reservation:=reserve_ap_receipt(req,h.po_id,h.item_id,'INV',1,10,'INR');
 if reservation is null or reservation is distinct from reserve_ap_receipt(req,h.po_id,h.item_id,'INV',1,10,'INR')
   or exists(select from pending_ap_receipts()) then raise exception 'AP replay or reserved balance';end if;
 if not exists(select from ap_receipt_reservations where id=reservation and hold_reason='MATCH_REVIEW')
 then raise exception 'missing review hold';end if;
end $$;
rollback;
