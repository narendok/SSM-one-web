import { InvoiceTaxReview } from "./InvoiceTaxReview";
import { ReceiptReservation } from "./ReceiptReservation";
import { acceptedUnits, InvoiceLineReview } from "./InvoiceLineReview";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

function complete(rows: { id: string }[], counts: { count: number }[]) {
  return Array.isArray(rows) && counts?.length === 1 && counts[0].count === rows.length &&
    rows.every(row => !!row.id) && new Set(rows.map(row => row.id)).size === rows.length;
}

export function ReceiptReview({ order }: { order: string }) {
  const { user } = useAuth();
  return user ? <Review key={user.id + order} order={order} actor={user.id} /> : null;
}

function Review({order,actor}: {order:string;actor:string}) {
  const [open,setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["finance-receipt-review",actor,order], enabled:open, retry:false, gcTime:0, staleTime:0,
    queryFn: async () => {
      const { data, error } = await supabase.from("purchase_orders").select(`
        id,po_number,vendor_id,currency,tax_amount,total_amount,status,approved_at,approved_by,
        line_count:purchase_order_items(count),receipt_count:goods_receipt_notes(count),
        lines:purchase_order_items(id,component_id,mpn,quantity_ordered,unit_cost),
        receipts:goods_receipt_notes(id,grn_number,vendor_invoice_number,
          item_count:goods_receipt_items(count),
          items:goods_receipt_items(id,component_id,po_item_id,lot_number,quantity_received,quantity_rejected,
            checks:incoming_inspections(grn_id,vendor_id,status,disposition_at,disposition_by)))
      `).eq("id",order).maybeSingle();
      if (error || !data || data.id !== order) throw new Error("Cannot read purchase order evidence.");
      if (!complete(data.lines, data.line_count) || !complete(data.receipts, data.receipt_count) ||
          data.receipts.some(receipt => !complete(receipt.items, receipt.item_count)))
        throw new Error("Incomplete PO or receipt evidence.");
      const items = data.receipts.flatMap(receipt => receipt.items.map(item => item.id));
      if (new Set(items).size !== items.length) throw new Error("Duplicate receipt line.");
      return data;
    },
  });
  const po = query.data;
  const totals = new Map(po?.lines.map(line => [
    line.id, po.vendor_id ? acceptedUnits(line, po.receipts, po.vendor_id) : null,
  ] as const));
  return <Card className="mx-4 mt-4 space-y-3 p-4">
    <Button variant="outline" aria-expanded={open} onClick={()=>setOpen(!open)}>Review PO and inspection quantities</Button>
    {open && (query.isPending || query.isFetching ? <p>Checking receipts…</p>
      : query.isError || !po ? <p role="alert">Order evidence unavailable or incomplete. <Button variant="link" onClick={()=>void query.refetch()}>Retry</Button></p>
      : <>
        <p className="font-medium">{po.po_number} · {po.status} · {po.currency}</p>
        {(!po.approved_at || !po.approved_by || !po.vendor_id) && <p role="alert">Check PO approval and supplier before matching.</p>}
        <p className="text-sm text-muted-foreground">Visible receipt evidence only. Check invoice allocation, prior payments, tax and approved terms separately. These quantities do not authorize payment.</p>
        {po.approved_at && po.approved_by && po.vendor_id && po.currency && !["DRAFT","CANCELLED","REJECTED","VOID"].includes(po.status) && (
          <section className="space-y-2">
            <h3 className="font-medium">Partial invoice check</h3>
            <p className="text-sm text-muted-foreground">Draft zero-tolerance comparison before rounding. Inputs are temporary. Confirm the published policy and tax before approval.</p>
            {Number.isFinite(po.tax_amount) && Number.isFinite(po.total_amount) && <InvoiceTaxReview order={po} />}
            {po.lines.map(line => <InvoiceLineReview key={line.id} line={line} currency={po.currency}
              units={totals.get(line.id) ?? null} />)}
          </section>
        )}
        {!po.receipts.length && <p>No accessible receipts for this order.</p>}
        {po.receipts.map(receipt => <section key={receipt.id} className="space-y-2 border-t pt-3">
          <h3 className="font-medium">{receipt.grn_number} · Supplier invoice {receipt.vendor_invoice_number || "not recorded"}</h3>
          {!receipt.items.length && <p>Receipt lines unavailable.</p>}
          {receipt.items.map(item => {
            const line = po.lines.find(l=>l.id===item.po_item_id);
            const check = item.checks;
            const matched = line && line.component_id && line.component_id === item.component_id;
            const source = matched && po.vendor_id && !!check &&
              check.grn_id === receipt.id && check.vendor_id === po.vendor_id;
            const accepted = source && check.status === "ACCEPTED" && (totals.get(line.id) ?? 0) > 0;
            const reason = !matched ? "Check PO line" : !item.quantity_received ? "No received quantity"
              : !source ? "Check inspection evidence" : check.status === "REJECTED" ? "QA rejected"
              : ["PENDING","HOLD"].includes(check.status) ? "Quality hold" : "Check disposition and quantity";
            return <div key={item.id} className="grid gap-2 rounded-md bg-muted/40 p-3 text-sm md:grid-cols-3">
              <div>{matched ? line.mpn : "Unmatched part"} · Lot {item.lot_number || "not recorded"}
                {matched && <p>Ordered {line.quantity_ordered} at {po.currency} {line.unit_cost} each</p>}</div>
              <div>Received {item.quantity_received}<p>Rejected at receipt {item.quantity_rejected}</p></div>
              <div className={accepted ? "font-medium" : "font-medium text-destructive"}>
                {accepted ? "QA accepted " + item.quantity_received : reason + " · Exclude from match"}
              </div>
              {import.meta.env.VITE_AP_RESERVATIONS_ENABLED === "true" && accepted && line &&
                po.approved_at && po.approved_by && po.currency && ["PARTIALLY_RECEIVED","RECEIVED"].includes(po.status) &&
                <ReceiptReservation actor={actor} order={order} line={line.id} item={item.id} currency={po.currency}
                  received={item.quantity_received} ordered={line.quantity_ordered} />}
            </div>;
          })}
        </section>)}
      </>)}
  </Card>;
}
