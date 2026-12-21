import { useState } from "react";

type Line = { id: string; component_id: string | null; quantity_ordered: number; unit_cost: number; mpn: string };
type Receipt = { id: string; items: Array<{
  id: string; po_item_id: string | null; component_id: string; quantity_received: number;
  checks: null | { status: string; vendor_id: string | null; grn_id: string; disposition_by: string | null; disposition_at: string | null };
}> };
export function acceptedUnits(line: Line, receipts: Receipt[], vendor: string) {
  const ids = new Set<string>();
  let units = 0;
  for (const receipt of receipts) for (const item of receipt.items) {
    if (item.po_item_id !== line.id) continue;
    const check = item.checks;
    if (check?.status !== "ACCEPTED") continue;
    if (!item.id || ids.has(item.id) || !line.component_id || line.component_id !== item.component_id ||
        check.vendor_id !== vendor || check.grn_id !== receipt.id || !check.disposition_by ||
        !check.disposition_at || !Number.isFinite(Date.parse(check.disposition_at)) ||
        !Number.isSafeInteger(item.quantity_received) || item.quantity_received <= 0) return null;
    ids.add(item.id);
    units += item.quantity_received;
  }
  return Number.isSafeInteger(units) && Number.isSafeInteger(line.quantity_ordered) &&
    units <= line.quantity_ordered ? units : null;
}

export function compareBill(units: number, prior: string, current: string, price: string, cost: number) {
  if (![prior,current].every(v => /^\d+$/.test(v) && Number.isSafeInteger(Number(v))) || Number(current) <= 0)
    return "Enter prior units (including zero) and positive whole invoice units.";
  if (Number(prior) > units) return "Prior bills exceed visible accepted units. Reconcile the ledger.";
  const remaining = units - Number(prior);
  if (Number(current) > remaining) return "Quantity exceeds remaining " + remaining + " units.";
  const decimal = /^(\d+)(?:\.(\d+))?$/;
  const po = decimal.exec(String(cost));
  const bill = decimal.exec(price);
  if (!po || !bill || !Number.isFinite(cost)) return "Check the PO and invoice unit prices.";
  const precision = Math.max(po[2]?.length ?? 0, bill[2]?.length ?? 0);
  const scaled = (match: RegExpExecArray) => BigInt(match[1] + (match[2] ?? "").padEnd(precision,"0"));
  if (scaled(bill) > scaled(po)) return "Invoice unit price exceeds PO price.";
  return "Within quantity and price limits. Remaining after this line: " + (remaining - Number(current));
}

export function InvoiceLineReview({line,units,currency}: {line: Line; units: number | null; currency:string}) {
  const [prior,setPrior] = useState("");
  const [current,setCurrent] = useState("");
  const [price,setPrice] = useState("");
  if (units === null) return <p role="alert">{line.mpn} · Reconcile accepted receipts and ordered quantity before comparison.</p>;
  if (!units) return null;
  return <details className="rounded-md border p-3 text-sm">
    <summary className="cursor-pointer font-medium">{line.mpn} · PO line {line.id.slice(0,8)} · {units} QA accepted · {currency} {line.unit_cost} each</summary>
    <p className="my-2">Manual comparison only. Enter cumulative prior billed units across all receipts for this PO line, excluding the current invoice. Combine repeated lines at the same price.</p>
    <div className="grid gap-2 md:grid-cols-3">
      <label>Previously billed units<input className="block w-full rounded border bg-background p-2" inputMode="numeric" value={prior} onChange={e=>setPrior(e.target.value)} /></label>
      <label>Invoice units<input className="block w-full rounded border bg-background p-2" inputMode="numeric" value={current} onChange={e=>setCurrent(e.target.value)} /></label>
      <label>Unit price ({currency})<input className="block w-full rounded border bg-background p-2" inputMode="decimal" maxLength={40} value={price} onChange={e=>setPrice(e.target.value)} /></label>
    </div>
    <p className="mt-2 font-medium" role="status">{compareBill(units,prior,current,price,line.unit_cost)}</p>
  </details>;
}
