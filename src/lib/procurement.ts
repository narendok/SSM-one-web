import {readInventoryPages} from "./assignment-pages";
import { supabase } from "@/integrations/supabase/client";

export type PoStatus = "DRAFT" | "SENT" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CANCELLED";

export interface Vendor {
  id: string;
  name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  gstin: string | null;
  address: string | null;
  payment_terms: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PurchaseOrderItem {
  id: string;
  po_id: string;
  component_id: string | null;
  mpn: string;
  description: string | null;
  quantity_ordered: number;
  quantity_received: number;
  quantity_rejected: number;
  short_closed: boolean;
  short_close_reason: string | null;
  unit_cost: number;
  total_cost: number;
  component?: { id: string; name: string; part_number: string; manufacturer: string | null } | null;
}

export interface PurchaseOrder {
  id: string;
  quote_release_required?: boolean;
  approved_at?: string | null;
  approved_by?: string | null;
  po_number: string;
  vendor_id: string | null;
  status: PoStatus;
  total_amount: number;
  tax_amount: number;
  currency: string;
  notes: string | null;
  expected_delivery_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  sent_to: string | null;
  sent_by: string | null;
  vendor?: Vendor | null;
  items?: PurchaseOrderItem[];
}

export interface GoodsReceiptNote {
  id: string;
  grn_number: string;
  po_id: string | null;
  vendor_invoice_number: string;
  vendor_invoice_date: string | null;
  received_by: string | null;
  storage_location_notes: string | null;
  created_at: string;
  po?: { po_number: string; vendor?: { name: string } | null } | null;
  inspections?: { status: string }[];
  items?: {
    id: string;
    quantity_received: number;
    quantity_rejected: number;
    rejection_reason: string | null;
    rejection_note: string | null;
    lot_number: string | null;
    component?: { name: string; part_number: string } | null;
    location?: { label: string; location_type: string } | null;
  }[];
}

export const GST_RATE = 0.18;

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹ 1,25,000.00 */
export function inr(value: number | null | undefined): string {
  return inrFormatter.format(Number(value ?? 0));
}

export function formatMoney(value: number | null | undefined, currency: string): string {
  if (currency === "INR") return inr(value);
  const amount = Number(value ?? 0);
  if (!/^[A-Z]{3}$/.test(currency)) return amount.toLocaleString("en-IN");
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, currencyDisplay: "code" }).format(amount);
}

export const PO_STATUSES: PoStatus[] = ["DRAFT", "SENT", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"];

export function statusLabel(s: string): string {
  return s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function statusVariant(s: string): "default" | "secondary" | "destructive" | "outline" {
  if (s === "RECEIVED") return "default";
  if (s === "CANCELLED") return "destructive";
  if (s === "DRAFT") return "outline";
  return "secondary";
}

const sb = supabase as any;

export async function fetchVendors(): Promise<Vendor[]> {
  const { data, error } = await sb.from("vendors").select("*").order("name");
  if (error) throw error;
  return (data ?? []) as Vendor[];
}

export async function upsertVendor(v: Partial<Vendor> & { name: string }): Promise<void> {
  const payload = {
    name: v.name,
    contact_person: v.contact_person || null,
    email: v.email || null,
    phone: v.phone || null,
    gstin: v.gstin || null,
    address: v.address || null,
    payment_terms: v.payment_terms || "30 Days Net",
    is_active: v.is_active ?? true,
  };
  const { error } = v.id
    ? await sb.from("vendors").update(payload).eq("id", v.id)
    : await sb.from("vendors").insert(payload);
  if (error) throw error;
}

const poFields = "*, component:components(id,name,part_number,manufacturer)";
const receiptFields = "id, quantity_received, quantity_rejected, rejection_reason, rejection_note, lot_number, component:components(name,part_number), location:locations(label,location_type)";

type WithCount<T> = T & { item_count: { count: number }[] };

// Embedded relations can reach the API row limit independently of the parent page.
async function completeItems<T extends { id: string }>(
  row: WithCount<{ id: string; items?: T[] }>,
  kind: "po" | "grn" | "inspection",
): Promise<T[]> {
  const expected = row.item_count?.[0]?.count;
  const incomplete = "Incomplete purchase or receipt lines. Refresh and retry.";
  if (!Number.isSafeInteger(expected) || expected < 0 || !Array.isArray(row.items) ||
      row.items.length > expected || new Set(row.items.map(i => i.id)).size !== row.items.length)
    throw new Error(incomplete);
  if (row.items.length === expected) return row.items;
  const po = kind === "po";
  const table = kind === "inspection" ? "incoming_inspections" : po ? "purchase_order_items" : "goods_receipt_items";
  const fields = kind === "inspection" ? "id,status" : po ? poFields : receiptFields;
  const lines = await readInventoryPages<T>(async (from, to) => {
    const { data, count, error } = await sb.from(table)
      .select(fields, { count: "exact" })
      .eq(po ? "po_id" : "grn_id", row.id).order("id").range(from, to);
    if (error) throw error;
    if (count !== expected) throw new Error(incomplete);
    return { data, count };
  });
  const ids = new Set(lines.map(i => i.id));
  if (row.items.some(i => !ids.has(i.id))) throw new Error(incomplete);
  return lines;
}

export async function fetchPurchaseOrders(): Promise<PurchaseOrder[]> {
  return readInventoryPages<PurchaseOrder>(async (from, to) => {
    const { data, count, error } = await sb.from("purchase_orders")
      .select(`*, vendor:vendors(*), items:purchase_order_items(${poFields}),item_count:purchase_order_items(count)`, { count: "exact" })
      .order("created_at", { ascending: false }).order("id").range(from, to);
    if (error) throw error;
    for (const po of (data ?? []) as WithCount<PurchaseOrder>[]) {
      po.items = (await completeItems(po, "po")).sort((a, b) => a.mpn.localeCompare(b.mpn));
    }
    return { data, count };
  });
}

export async function fetchGrns(grnId?: string, orderId?: string): Promise<GoodsReceiptNote[]> {
  return readInventoryPages<GoodsReceiptNote>(async (from, to) => {
    let query = sb.from("goods_receipt_notes")
      .select(`*, po:purchase_orders(po_number, vendor:vendors(name)), inspections:incoming_inspections!incoming_inspections_grn_id_fkey(id,status), inspection_count:incoming_inspections!incoming_inspections_grn_id_fkey(count), items:goods_receipt_items(${receiptFields}),item_count:goods_receipt_items(count)`, { count: "exact" })
      .order("created_at", { ascending: false }).order("id");
    if (grnId) query = query.eq("id", grnId);
    if (orderId) query = query.eq("po_id", orderId);
    const { data, count, error } = await query.range(from, to);
    if (error) throw error;
    for (const receipt of (data ?? []) as (WithCount<GoodsReceiptNote> & {
      inspections: { id: string; status: string }[];
      inspection_count: { count: number }[];
    })[]) {
      receipt.inspections = await completeItems({
        id: receipt.id, items: receipt.inspections, item_count: receipt.inspection_count,
      }, "inspection");
      receipt.items = await completeItems(receipt, "grn");
    }
    return { data, count };
  });
}

export interface NewPoLine {
  component_id: string | null;
  mpn: string;
  description: string | null;
  quantity_ordered: number;
  unit_cost: number;
}

export async function createPurchaseOrder(input: {
  vendor_id: string;
  expected_delivery_date: string | null;
  notes: string | null;
  tax_amount: number;
  items: NewPoLine[];
}): Promise<{ po_id: string; po_number: string; total_amount: number }> {
  const { data, error } = await sb.rpc("create_purchase_order", {
    _vendor_id: input.vendor_id,
    _expected_delivery_date: input.expected_delivery_date,
    _notes: input.notes,
    _tax_amount: input.tax_amount,
    _items: input.items,
  });
  if (error) throw error;
  return data as { po_id: string; po_number: string; total_amount: number };
}

export interface NewGrnLine {
  po_item_id: string;
  component_id: string;
  location_id: string | null;
  location_type?: string;
  location_label?: string;
  quantity: number;
  quantity_rejected?: number;
  rejection_reason?: string | null;
  rejection_note?: string | null;
  lot_number?: string | null;
}

export const REJECTION_REASONS = [
  "Damaged in transit",
  "Wrong part supplied",
  "Failed incoming test",
  "Short quantity",
  "Other",
] as const;

export async function createGrn(input: {
  po_id: string;
  vendor_invoice_number: string;
  vendor_invoice_date: string | null;
  storage_notes: string | null;
  items: NewGrnLine[];
  idempotency_key: string;
}): Promise<{ grn_id: string; grn_number: string; total_quantity: number; total_rejected: number; po_status: string }> {
  const { data, error } = await sb.rpc("create_grn", {
    _po_id: input.po_id,
    _vendor_invoice_number: input.vendor_invoice_number,
    _vendor_invoice_date: input.vendor_invoice_date,
    _storage_notes: input.storage_notes,
    _items: input.items,
    _idempotency_key: input.idempotency_key,
  });
  if (error) throw error;
  return data as { grn_id: string; grn_number: string; total_quantity: number; total_rejected: number; po_status: string };
}

export async function setPoStatus(id: string, status: PoStatus): Promise<void> {
  const { error } = await sb.from("purchase_orders").update({ status }).eq("id", id);
  if (error) throw error;
}

export interface SearchablePart {
  id: string;
  name: string;
  part_number: string;
  manufacturer: string | null;
  cost: number | null;
  total_quantity: number;
  locations: { id: string; label: string; location_type: string; quantity: number }[];
}

export async function fetchSearchableParts(): Promise<SearchablePart[]> {
  const data=await readInventoryPages<SearchablePart>(async(from,to)=>{
    const page=await sb.from("components").select("id,name,part_number,manufacturer,cost,locations(id,label,location_type,quantity)",{count:"exact"}).order("name").order("id").range(from,to);
    if(page.error)throw page.error;
    return page;
  });
  return ((data ?? []) as any[]).map((c) => ({
    ...c,
    locations: c.locations ?? [],
    total_quantity: (c.locations ?? []).reduce((s: number, l: any) => s + (l.quantity ?? 0), 0),
  })) as SearchablePart[];
}

const purchaseCalendar=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata"});
export function purchaseDay(){return purchaseCalendar.format(new Date())}
export function deliveryDays(po:PurchaseOrder,today=purchaseDay()):number|null{
  if(!po.expected_delivery_date || !["SENT","PARTIALLY_RECEIVED"].includes(po.status))return null;
  if(po.items && poPendingQty(po)<=0)return null;
  const days=(Date.parse(po.expected_delivery_date)-Date.parse(today))/86400000;
  return Number.isInteger(days)?days:null;
}
export function isOverdue(po: PurchaseOrder): boolean {
  return (deliveryDays(po)??0)<0;
}

/** Units still owed by the vendor on a line (short-closed lines owe nothing). */
export function pendingQty(item: PurchaseOrderItem): number {
  if (item.short_closed) return 0;
  return Math.max(0, item.quantity_ordered - item.quantity_received - (item.quantity_rejected ?? 0));
}

export function poPendingQty(po: PurchaseOrder): number {
  return (po.items ?? []).reduce((s, i) => s + pendingQty(i), 0);
}

export function poReceivedPct(po: PurchaseOrder): number {
  const ordered = (po.items ?? []).reduce((s, i) => s + i.quantity_ordered, 0);
  if (!ordered) return 0;
  const done = (po.items ?? []).reduce((s, i) => s + Math.min(i.quantity_ordered, i.quantity_received + (i.short_closed ? i.quantity_ordered - i.quantity_received : 0)), 0);
  return Math.round((done / ordered) * 100);
}

export async function shortClosePoItem(itemId: string, reason: string, undo = false): Promise<void> {
  const { error } = await sb.rpc("short_close_po_item", { _item_id: itemId, _reason: reason, _undo: undo });
  if (error) throw error;
}

/** Quick-adds a stockable part for a PO line that isn't linked to inventory yet. */
export async function quickCreateComponentForPoItem(input: {
  po_item_id: string;
  existingId?: string;
  mpn: string;
  name: string;
  manufacturer: string | null;
  category_id: string | null;
  cost: number | null;
  needs_review: boolean;
}): Promise<string> {
  const rpc=supabase.rpc.bind(supabase) as unknown as (name:"bind_inward_component",args:Record<string,string|null>)=>Promise<{data:string|null;error:{code:string;message:string}|null}>;
  const {data,error}=await rpc("bind_inward_component",{
    p_item:input.po_item_id,p_mpn:input.mpn,p_existing:input.existingId??null,
    p_category:input.category_id,p_name:input.name,p_manufacturer:input.manufacturer
  });
  if(error?.code==="PGRST202")throw new Error("Inventory linking awaits backend activation.");
  if(error?.message==="Select existing inventory part") throw new Error("This part exists. Refresh and select its inventory record.");
  if(error||!data)throw new Error("Check inventory access, open quantity, category and exact part number.");
  const saved=await supabase.from("purchase_order_items").select("component_id,mpn").eq("id",input.po_item_id).single();
  if(saved.error||saved.data?.component_id!==data||saved.data.mpn!==input.mpn||(input.existingId&&input.existingId!==data))
    throw new Error("Part link unconfirmed. Refresh the purchase order before retrying.");
  return data;
}

export interface PendingLine {
  po: PurchaseOrder;
  item: PurchaseOrderItem;
  pending: number;
  overdue: boolean;
  days: number|null;
}

export function pendingLines(orders: PurchaseOrder[], today=purchaseDay()): PendingLine[] {
  const out: PendingLine[] = [];
  for (const po of orders) {
    if (po.status !== "SENT" && po.status !== "PARTIALLY_RECEIVED") continue;
    const days=deliveryDays(po,today);
    for (const item of po.items ?? []) {
      const pending = pendingQty(item);
      if (pending <= 0) continue;
      out.push({ po, item, pending, days, overdue: days!==null && days<0 });
    }
  }
  return out.sort((a, b) => {
    const da = a.po.expected_delivery_date ?? "9999-12-31";
    const db = b.po.expected_delivery_date ?? "9999-12-31";
    return da.localeCompare(db);
  });
}

export interface RejectedLine {
  grn: GoodsReceiptNote;
  item: NonNullable<GoodsReceiptNote["items"]>[number];
}

export function rejectedLines(grns: GoodsReceiptNote[]): RejectedLine[] {
  const out: RejectedLine[] = [];
  for (const grn of grns) {
    for (const item of grn.items ?? []) {
      if ((item.quantity_rejected ?? 0) > 0) out.push({ grn, item });
    }
  }
  return out;
}
