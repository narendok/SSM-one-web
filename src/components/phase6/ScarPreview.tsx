import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Source = { actorId: string; id: string; grn: string; inspection: string; vendor: string };

async function loadCover(source: Source) {
  const { data, error } = await supabase.from("supplier_ncrs").select(`
    ncr_number,issue_summary,response_due_date,
    supplier:operational_vendors(name),
    receipt:goods_receipt_notes(grn_number,po_id,po:operational_receiving_purchase_orders(po_number,vendor_id)),
    inspection:incoming_inspections(status,findings,grn_id,vendor_id,
      item:goods_receipt_items(grn_id,lot_number,component_id,component:components(part_number),
        line:operational_receiving_purchase_order_items(po_id,component_id)))
  `).eq("id", source.id).eq("vendor_id", source.vendor).eq("grn_id", source.grn)
    .eq("inspection_id", source.inspection).maybeSingle();
  if (error || !data) throw new Error("Unable to verify the NCR. Refresh the list or check access.");
  const { receipt, inspection, supplier } = data;
  const item = inspection?.item;
  if (inspection?.status !== "REJECTED") throw new Error("A visible rejected inspection is required.");
  if (!receipt?.po_id || !receipt.po?.po_number?.trim() || !receipt.grn_number.trim() ||
      !supplier?.name?.trim() || !item?.component?.part_number?.trim() || !item.line ||
      !data.ncr_number.trim() || !data.issue_summary.trim())
    throw new Error("Missing source details. Check the supplier, receipt, PO line, part and defect.");
  if (inspection.grn_id !== source.grn || item.grn_id !== source.grn ||
      inspection.vendor_id !== source.vendor || receipt.po.vendor_id !== source.vendor ||
      item.line.po_id !== receipt.po_id || item.line.component_id !== item.component_id)
    throw new Error("Source mismatch. Reconcile the supplier, receipt and PO line before preparing a SCAR.");
  return [
    ["Supplier", supplier.name], ["NCR", data.ncr_number], ["Purchase order", receipt.po.po_number],
    ["Receipt", receipt.grn_number], ["Part", item.component.part_number], ["Lot", item.lot_number],
    ["Defect", data.issue_summary], ["Inspection findings", inspection.findings],
    ["Response due", data.response_due_date],
  ];
}

export function ScarPreview(source: Source) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["scar-cover", source], enabled: open, retry: false, staleTime: 0, gcTime: 0,
    queryFn: () => loadCover(source),
  });
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button size="sm" variant="outline" className="mt-1 block" onClick={() => setOpen(true)}>Preview SCAR</Button>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Supplier corrective action request</DialogTitle>
        <DialogDescription>Draft for internal review. Nothing has been sent or approved.</DialogDescription>
      </DialogHeader>
      {query.isFetching || query.isPending ? <p role="status">Checking inspection and purchase order…</p>
        : query.isError ? <p role="alert">{query.error.message}</p>
        : <><dl className="grid grid-cols-[auto_1fr] gap-3">{query.data.map(([label, value]) =>
          <div className="contents" key={label}><dt className="text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">{value || "Not recorded"}</dd></div>)}</dl>
          <p>Please provide containment measures, root cause, corrective actions and verification evidence.</p></>}
    </DialogContent>
  </Dialog>;
}
