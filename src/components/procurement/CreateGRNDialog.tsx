import {useAuth} from "@/hooks/useAuth";
import { useNavigate } from "@tanstack/react-router";
import { usePermission } from "@/components/PermissionGate";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PlusCircle } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import {
  createGrn,
  fetchPurchaseOrders,
  fetchSearchableParts,
  pendingQty,
  quickCreateComponentForPoItem,
  REJECTION_REASONS,
  type NewGrnLine,
  type PurchaseOrder,
  type PurchaseOrderItem,
} from "@/lib/procurement";

const NEW_LOCATION = "__new";
const NO_REASON = "__none";

interface RowState {
  qty: number;
  rejected: number;
  reason: string;
  note: string;
  location: string;
  newLabel: string;
  lot: string;
}

const EMPTY_ROW: RowState = {
  qty: 0,
  rejected: 0,
  reason: NO_REASON,
  note: "",
  location: NEW_LOCATION,
  newLabel: "",
  lot: "",
};

export function CreateGRNDialog({
  open,
  onOpenChange,
  poId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  poId?: string | null;
  onCreated?: (receipt: { id: string; number: string }) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const {user}=useAuth();
  const canInspect = usePermission("quality.view");
  const { data: orders = [], isSuccess: ordersReady, isError: ordersFailed, refetch: reloadOrders } = useQuery({ queryKey: ["purchase_orders",user?.id], queryFn: fetchPurchaseOrders });
  const { data: parts = [], isSuccess:partsReady,isError:partsFailed,refetch:reloadParts } = useQuery({ queryKey: ["procurement_parts",user?.id], queryFn: fetchSearchableParts });
  const { data: categories = [] } = useQuery({
    queryKey: ["grn_categories"],
    queryFn: async () => {
      const { data } = await supabase.from("categories").select("id,name,slug").order("sort_order");
      return (data ?? []) as { id: string; name: string; slug: string }[];
    },
  });

  const receivable = useMemo(
    () => orders.filter((o) => o.status === "SENT" || o.status === "PARTIALLY_RECEIVED"),
    [orders],
  );

  const [selected, setSelected] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [storeNotes, setStoreNotes] = useState("");
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [saving, setSaving] = useState(false);
  const posting = useRef(false);
  const [quickAdd, setQuickAdd] = useState<PurchaseOrderItem | null>(null);
  const [existingId,setExistingId]=useState("");
  const matching=quickAdd?parts.filter(p=>p.part_number.trim()===quickAdd.mpn.trim()):[];
  const [qaName, setQaName] = useState("");
  const [qaManufacturer, setQaManufacturer] = useState("");
  const [qaCategory, setQaCategory] = useState(NO_REASON);
  const [qaBusy, setQaBusy] = useState(false);
  const [pendingReceipt, setPendingReceipt] = useState<Parameters<typeof createGrn>[0] | null>(null);

  useEffect(() => {
    if (open) {
      setSelected(poId ?? "");
      setInvoiceNo("");
      setInvoiceDate("");
      setStoreNotes("");
      setRows({});
      setPendingReceipt(null);
    }
  }, [open, poId]);

  const po: PurchaseOrder | undefined = useMemo(() => receivable.find((o) => o.id === selected), [receivable, selected]);
  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);

  function row(id: string): RowState {
    return rows[id] ?? EMPTY_ROW;
  }
  function setRow(id: string, patch: Partial<RowState>) {
    setRows((r) => ({ ...r, [id]: { ...(r[id] ?? EMPTY_ROW), ...patch } }));
  }

  function openQuickAdd(it: PurchaseOrderItem) {
    setExistingId("");setQuickAdd(it);
    setQaName(it.description ?? it.mpn);
    setQaManufacturer("");
    setQaCategory(NO_REASON);
  }

  async function saveQuickAdd(skipDetails: boolean) {
    if (!quickAdd||!partsReady||qaBusy||(matching.length&&!matching.some(p=>p.id===existingId))) return;
    setQaBusy(true);
    try {
      await quickCreateComponentForPoItem({
        po_item_id: quickAdd.id,existingId:existingId||undefined,
        mpn: quickAdd.mpn,
        name: skipDetails ? quickAdd.mpn : qaName.trim() || quickAdd.mpn,
        manufacturer: skipDetails ? null : qaManufacturer.trim() || null,
        category_id: skipDetails || qaCategory === NO_REASON ? null : qaCategory,
        cost: quickAdd.unit_cost,
        needs_review: true,
      });
      toast.success(existingId?"Existing inventory part linked":`${quickAdd.mpn} added to inventory — it is flagged for review so you can finish the details later.`);
      setQuickAdd(null);
      await qc.invalidateQueries({ queryKey: ["purchase_orders"] }); void qc.invalidateQueries({queryKey:["department_dashboard","procurement"]});
      await qc.invalidateQueries({ queryKey: ["procurement_parts"] });
      qc.invalidateQueries({ queryKey: ["components"] });
    } catch (e: any) {
      toast.error(e.message ?? "Could not add the part");
    } finally {
      setQaBusy(false);
    }
  }

  async function submit() {
    if (posting.current) return;
    if (pendingReceipt) return postReceipt(pendingReceipt);
    if (!ordersReady || !po) return toast.error("Select an available purchase order awaiting delivery");
    if (!invoiceNo.trim()) return toast.error("Vendor invoice number is required");

    const items: NewGrnLine[] = [];
    for (const it of po.items ?? []) {
      const r = row(it.id);
      const qty = Number(r.qty);
      const rej = Number(r.rejected);
      if (!Number.isFinite(qty) || !Number.isFinite(rej) || qty < 0 || rej < 0) {
        toast.error(`${it.mpn}: enter non-negative received and rejected quantities`);
        return;
      }
      if (qty <= 0 && rej <= 0) continue;
      if (!it.component_id) {
        toast.error(`${it.mpn} is not in inventory yet — use "Add part" on that line first`);
        return;
      }
      const remaining = pendingQty(it);
      if (qty + rej > remaining) {
        toast.error(`${it.mpn}: accepted + rejected cannot exceed the ${remaining} still pending`);
        return;
      }
      if (rej > 0 && r.reason === NO_REASON) {
        toast.error(`${it.mpn}: choose why the ${rej} units were rejected`);
        return;
      }
      if (qty > 0 && r.location === NEW_LOCATION && !r.newLabel.trim()) {
        toast.error(`${it.mpn}: enter a storage location for accepted units`);
        return;
      }
      items.push({
        po_item_id: it.id,
        component_id: it.component_id,
        location_id: r.location === NEW_LOCATION ? null : r.location,
        location_type: "store",
        location_label: r.location === NEW_LOCATION ? r.newLabel.trim() || undefined : undefined,
        quantity: qty,
        quantity_rejected: rej,
        rejection_reason: rej > 0 ? r.reason : null,
        rejection_note: rej > 0 ? r.note.trim() || null : null,
        lot_number: r.lot.trim() || null,
      });
    }
    if (!items.length) return toast.error("Enter at least one accepted or rejected quantity");

    const payload = {
      po_id: po.id,
      vendor_invoice_number: invoiceNo.trim(),
      vendor_invoice_date: invoiceDate || null,
      storage_notes: storeNotes.trim() || null,
      items,
      idempotency_key: crypto.randomUUID(),
    };
    setPendingReceipt(payload);
    await postReceipt(payload);
  }

  async function postReceipt(payload: Parameters<typeof createGrn>[0]) {
    posting.current = true;
    setSaving(true);
    try {
      const res = await createGrn(payload);
      setPendingReceipt(null);
      toast.success(
        `${res.grn_number} posted. ${res.total_quantity} units are on quality hold pending incoming inspection` +
          (res.total_rejected ? `; ${res.total_rejected} rejected.` : "."),
        canInspect && res.grn_id ? {
          action: { label: "View inspections", onClick: () => void navigate({
            to: "/quality/incoming", search: { grn: res.grn_id, inspection: undefined },
          }) },
        } : undefined,
      );
      qc.invalidateQueries({ queryKey: ["purchase_orders"] }); void qc.invalidateQueries({queryKey:["department_dashboard","procurement"]});
      qc.invalidateQueries({ queryKey: ["grns"] });
      void qc.invalidateQueries({ queryKey: ["finance-receipt-review"] });
      void qc.invalidateQueries({ queryKey: ["ap-inbox"] });
      qc.invalidateQueries({ queryKey: ["procurement_parts"] });
      qc.invalidateQueries({ queryKey: ["components"] });
      void qc.invalidateQueries({ queryKey: ["incoming_inspections"] });
      void qc.invalidateQueries({ queryKey: ["inventory_lots"] });
      void qc.invalidateQueries({ queryKey: ["inventory_lots_summary"] });
      void qc.invalidateQueries({ queryKey: ["assign_held_lots"] });
      onOpenChange(false);
      if (res.grn_id) onCreated?.({ id: res.grn_id, number: res.grn_number });
    } catch (e: any) {
      toast.error(e.message ?? "Could not record the goods receipt");
    } finally {
      posting.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!posting.current) onOpenChange(next); }}>
        <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New goods receipt note</DialogTitle>
          </DialogHeader>

          <fieldset disabled={Boolean(pendingReceipt)}>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1 sm:col-span-2">
              <Label>Purchase order *</Label>
              <Select value={selected} disabled={!ordersReady || Boolean(pendingReceipt)} onValueChange={(id) => {
                setSelected(id);
                setRows({});
                setPendingReceipt(null);
              }}>
                <SelectTrigger><SelectValue placeholder="Select a sent PO" /></SelectTrigger>
                <SelectContent>
                  {receivable.length === 0 && <SelectItem value="__none" disabled>No POs awaiting delivery</SelectItem>}
                  {receivable.map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.po_number} — {o.vendor?.name ?? "No vendor"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {ordersFailed && <p role="alert" className="text-sm text-destructive">
                Purchase orders could not be loaded.
                <Button variant="link" type="button" onClick={() => void reloadOrders()}>Retry</Button>
              </p>}
              {ordersReady && selected && !po && <p role="alert" className="text-sm text-destructive">
                The selected purchase order is no longer awaiting delivery. Select another order.
              </p>}
            </div>
            <div className="space-y-1">
              <Label>Vendor invoice no. *</Label>
              <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Invoice date</Label>
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </div>
            <div className="space-y-1 sm:col-span-4">
              <Label>Storage notes</Label>
              <Input value={storeNotes} onChange={(e) => setStoreNotes(e.target.value)} placeholder="Optional storage notes" />
            </div>
          </div>

          {po && (
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Part</TableHead>
                    <TableHead className="text-right">Pending</TableHead>
                    <TableHead className="text-right w-24">Accepted</TableHead>
                    <TableHead className="text-right w-24">Rejected</TableHead>
                    <TableHead className="min-w-48">Rejection reason</TableHead>
                    <TableHead className="min-w-56">Storage location</TableHead>
                    <TableHead className="w-32">Lot / date code</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(po.items ?? []).map((it) => {
                    const r = row(it.id);
                    const part = it.component_id ? partById.get(it.component_id) : undefined;
                    const pending = pendingQty(it);
                    return (
                      <TableRow key={it.id}>
                        <TableCell>
                          <div className="font-medium">{it.mpn}</div>
                          <div className="text-xs text-muted-foreground">{it.description ?? it.component?.name}</div>
                          {!it.component_id && (
                            <Button size="sm" variant="outline" className="mt-1 h-7" onClick={() => openQuickAdd(it)}>
                              <PlusCircle className="h-3.5 w-3.5" /> Add part
                            </Button>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {pending}
                          <div className="text-xs text-muted-foreground">of {it.quantity_ordered}</div>
                        </TableCell>
                        <TableCell>
                          <Input type="number" min={0} max={pending} value={r.qty || ""}
                            placeholder={String(pending)}
                            onChange={(e) => setRow(it.id, { qty: Number(e.target.value) })}
                            className="h-8 text-right" disabled={pending <= 0} />
                        </TableCell>
                        <TableCell>
                          <Input type="number" min={0} max={pending} value={r.rejected || ""}
                            placeholder="0"
                            onChange={(e) => setRow(it.id, { rejected: Number(e.target.value) })}
                            className="h-8 text-right" disabled={pending <= 0} />
                        </TableCell>
                        <TableCell>
                          <Select value={r.reason} onValueChange={(v) => setRow(it.id, { reason: v })} disabled={!r.rejected}>
                            <SelectTrigger className="h-8"><SelectValue placeholder="Why rejected?" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NO_REASON}>No rejection</SelectItem>
                              {REJECTION_REASONS.map((reason) => (
                                <SelectItem key={reason} value={reason}>{reason}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {r.rejected > 0 && (
                            <Input className="h-8 mt-1" value={r.note} placeholder="Note (optional)"
                              onChange={(e) => setRow(it.id, { note: e.target.value })} />
                          )}
                        </TableCell>
                        <TableCell>
                          <Select value={r.location} onValueChange={(v) => setRow(it.id, { location: v })}>
                            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {(part?.locations ?? []).map((l) => (
                                <SelectItem key={l.id} value={l.id}>{l.location_type}: {l.label} ({l.quantity})</SelectItem>
                              ))}
                              <SelectItem value={NEW_LOCATION}>New location…</SelectItem>
                            </SelectContent>
                          </Select>
                          {r.location === NEW_LOCATION && (
                            <Input className="h-8 mt-1" value={r.newLabel}
                              onChange={(e) => setRow(it.id, { newLabel: e.target.value })}
                              placeholder="Enter storage location" />
                          )}
                        </TableCell>
                        <TableCell>
                          <Input className="h-8" value={r.lot} onChange={(e) => setRow(it.id, { lot: e.target.value })} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          </fieldset>

          {pendingReceipt && !saving && (
            <p role="status" className="text-sm text-muted-foreground">
              Receipt posting is unconfirmed. Retry sends the original invoice and quantities. To make corrections, cancel and check Goods Inward first.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => { if (!posting.current) onOpenChange(false); }}>Cancel</Button>
            <Button onClick={submit} disabled={saving || (!pendingReceipt && (!ordersReady || !po))}>{saving ? "Posting…" : pendingReceipt ? "Retry original receipt" : "Post GRN for quality review"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!quickAdd} onOpenChange={(v) => !v && setQuickAdd(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add {quickAdd?.mpn} to inventory</DialogTitle></DialogHeader>
          {!partsReady ? <p role="status">{partsFailed?<Button onClick={()=>void reloadParts()}>Retry inventory lookup</Button>:"Checking inventory…"}</p>:matching.length?<><label>Matching inventory part<select aria-label="Matching inventory part" value={existingId} onChange={e=>setExistingId(e.target.value)} className="w-full border bg-background p-2"><option value="">Verify and select a part</option>{matching.map(p=><option key={p.id} value={p.id}>{p.name} · {p.manufacturer??"Unknown manufacturer"} · {p.id.slice(0,8)}</option>)}</select></label>
 <Button disabled={!existingId||qaBusy} onClick={()=>saveQuickAdd(false)}>Link existing part</Button></>:<>
 <p className="text-sm text-muted-foreground">
            Fill in what you know — you can skip and finish later. Either way the part shows up in the review list on the inventory page.
          </p>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Part name</Label>
              <Input value={qaName} onChange={(e) => setQaName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Manufacturer</Label>
              <Input value={qaManufacturer} onChange={(e) => setQaManufacturer(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={qaCategory} onValueChange={setQaCategory}>
                <SelectTrigger><SelectValue placeholder="Uncategorized" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_REASON}>Decide later (Uncategorized)</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => saveQuickAdd(true)} disabled={qaBusy}>Skip for now</Button>
            <Button onClick={() => saveQuickAdd(false)} disabled={qaBusy}>Save part</Button>
          </DialogFooter></> }
        </DialogContent>
      </Dialog>
    </>
  );
}
