import { useAuth } from "@/hooks/useAuth";
import { useState } from "react";
import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PermissionGate } from "@/components/PermissionGate";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CreateGRNDialog } from "@/components/procurement/CreateGRNDialog";
import { fetchGrns } from "@/lib/procurement";

export const Route = createFileRoute("/_authenticated/procurement/inward")({
  validateSearch: (search: Record<string, unknown>) => ({
    grn: z.string().uuid().optional().catch(undefined).parse(search.grn),
    order: z.string().uuid().optional().catch(undefined).parse(search.order),
  }),
  component: () => (
    <PermissionGate permission="procurement.view">
      <InwardScope />
    </PermissionGate>
  ),
  head: () => ({
    meta: [
      { title: "Inwarding (GRN) — PartsBench procurement" },
      { name: "description", content: "Receive purchase order shipments against vendor invoices and track incoming quality holds." },
      { property: "og:title", content: "Inwarding (GRN) — PartsBench procurement" },
      { property: "og:description", content: "Goods receipt notes link received material to incoming inspection and the activity log." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function InwardScope() {
  const { grn, order } = Route.useSearch();
  const { user } = useAuth(); if (!user) return null; return <InwardPage actor={user.id} key={`${user.id}:${grn ?? "all"}:${order ?? "all"}`} grn={grn} order={order} />;
}

function InwardPage({ actor, grn, order }: { actor: string; grn?: string; order?: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ id: string; number: string } | null>(null);
  const { data: grns = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["grns", grn ?? null, order ?? null, actor], queryFn: () => fetchGrns(grn, order),
  });

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold flex-1">{order ? "Purchase order receipts" : grn ? "Goods receipt" : "Material inwarding"}</h1>
        <PermissionGate permission="inventory.manage"><Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New goods receipt note</Button></PermissionGate>
      </div>

      {order && (
        <Button asChild variant="link" className="px-0 mr-4">
          <Link to="/procurement/orders" search={{ order }}>
            Back to {grns[0]?.po?.po_number ?? "purchase order"}
          </Link>
        </Button>
      )}
      {(grn || order) && <Button asChild variant="link" className="px-0"><Link to="/procurement/inward" search={{ grn: undefined, order: undefined }}>Show all goods receipts</Link></Button>}
      {saved && (
        <p role="status" className="text-sm">
          {saved.number} posted.{" "}
          <Link className="text-primary underline" to="/procurement/inward" search={{ grn: saved.id, order: undefined }}>
            Open saved receipt
          </Link>
        </p>
      )}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>GRN</TableHead>
              <TableHead>PO</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Received items</TableHead>
              <TableHead className="text-right">Accepted at receipt</TableHead>
              <TableHead className="text-right">Rejected at receipt</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Quality</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Goods receipt notes could not be loaded. <Button variant="link" onClick={() => void refetch()}>Retry</Button></TableCell></TableRow>}
            {isLoading && !isError && <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>}
            {!isLoading && !isError && grns.length === 0 && (
              <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">{grn ? "This goods receipt is unavailable." : order ? "No goods receipts for this purchase order yet." : "No goods receipts yet."}</TableCell></TableRow>
            )}
            {!isError && grns.map((g) => (
              <TableRow key={g.id}>
                <TableCell className="font-medium">{g.grn_number}</TableCell>
                <TableCell>
                  {g.po_id && g.po?.po_number ? (
                    <Link className="text-primary hover:underline" to="/procurement/orders" search={{ order: g.po_id }}>
                      {g.po.po_number}
                    </Link>
                  ) : "—"}
                </TableCell>
                <TableCell>{g.po?.vendor?.name ?? "—"}</TableCell>
                <TableCell>
                  {g.vendor_invoice_number}
                  {g.vendor_invoice_date && <div className="text-xs text-muted-foreground">{g.vendor_invoice_date}</div>}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {(g.items ?? []).map((i) => (
                      <Badge key={i.id} variant="secondary" className="font-normal">
                        {i.component?.part_number ?? "part"} ×{i.quantity_received}
                        {i.quantity_rejected > 0 && ` · ${i.quantity_rejected} rejected`}
                        {i.location ? ` → ${i.location.label}` : ""}
                      </Badge>
                    ))}
                  </div>
                  {(g.items ?? []).some((item) => item.quantity_rejected > 0) && (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer">Rejection details</summary>
                      <ul className="mt-1 space-y-1">
                        {(g.items ?? []).filter((item) => item.quantity_rejected > 0).map((item) => (
                          <li key={item.id}>
                            <span className="font-medium">{item.component?.part_number ?? "Part"} · {item.quantity_rejected} rejected</span>
                            <span className="block text-muted-foreground">{item.rejection_reason || "Reason not recorded"}</span>
                            {item.rejection_note && <span className="block whitespace-pre-wrap break-words">{item.rejection_note}</span>}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {g.storage_location_notes && (
                    <div className="text-xs text-muted-foreground mt-1">{g.storage_location_notes}</div>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {(g.items ?? []).reduce((s, i) => s + i.quantity_received, 0)}
                </TableCell>
                <TableCell className="text-right">
                  {(g.items ?? []).reduce((sum, item) => sum + (item.quantity_rejected ?? 0), 0)}
                </TableCell>
                <TableCell className="text-muted-foreground">{new Date(g.created_at).toLocaleDateString("en-IN")}</TableCell>
                <TableCell>
                  <PermissionGate permission="inventory.view">
                    <Button asChild variant="link" size="sm">
                      <Link to="/stores/inventory" search={{ grn: g.id }}>View receipt lots</Link>
                    </Button>
                  </PermissionGate>
                  {g.po_id && g.po && (
                    <PermissionGate permission="finance.view">
                      <Button asChild variant="link" size="sm">
                        <Link to="/finance/payment-plans" search={{ order: g.po_id, status: undefined }}>View payment milestones</Link>
                      </Button>
                    </PermissionGate>
                  )}
                  <Button asChild variant="link" size="sm">
                    <Link to="/procurement/supplier-quality" search={{ grn: g.id }}>View supplier NCRs</Link>
                  </Button>
                  <PermissionGate permission="quality.view">
                    {(g.inspections ?? []).length > 0 && (
                      <ul className="text-xs text-muted-foreground">
                        {Object.entries((g.inspections ?? []).reduce<Record<string, number>>((counts, item) => {
                          counts[item.status] = (counts[item.status] ?? 0) + 1;
                          return counts;
                        }, {})).map(([status, count]) => (
                          <li key={status}>{status.replaceAll("_", " ")} · {count}</li>
                        ))}
                      </ul>
                    )}
                  </PermissionGate>
                  <PermissionGate permission="quality.view">
                    <Button asChild variant="link" size="sm">
                      <Link to="/quality/incoming" search={{ grn: g.id, inspection: undefined }}>View inspections</Link>
                    </Button>
                  </PermissionGate>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <CreateGRNDialog open={open} onOpenChange={setOpen} poId={order} onCreated={setSaved} />
    </div>
  );
}
