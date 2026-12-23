import { readInventoryPages } from "@/lib/assignment-pages";
import { IqcSample, type IqcCounts } from "@/components/phase6/IqcSample";
import { iqcCutoff, iqcQueue, iqcReviewHours } from "@/components/phase6/iqcQueue";
import { useAuth } from "@/hooks/useAuth";
import { InspectionNcr } from "@/components/phase6/InspectionNcr";
import { useState } from "react";
import { z } from "zod";
import { PermissionGate } from "@/components/PermissionGate";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { updateIncomingInspection } from "@/lib/phase6.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
export const Route = createFileRoute("/_authenticated/quality/incoming")({
  validateSearch: (search: Record<string, unknown>) => ({
    grn: z.string().uuid().optional().catch(undefined).parse(search.grn),
    inspection: z.string().uuid().optional().catch(undefined).parse(search.inspection),
  }),
  component: function IncomingQualityRoute() {
    const { grn, inspection } = Route.useSearch();
    const { user } = useAuth();
    if (!user) return null;
    return <PermissionGate permission="quality.view"><IncomingQualityPage actorId={user.id} key={`${user.id}:${grn ?? "all"}:${inspection ?? "all"}`} grn={grn} inspection={inspection} /></PermissionGate>;
  },
  head: () => ({ meta: [{ title: "Incoming quality — SSM One" }, { name: "description", content: "Review received material and release, hold, or reject lots with traceable incoming-quality decisions." }, { property: "og:title", content: "Incoming quality — SSM One" }, { property: "og:description", content: "Control incoming material disposition and inventory availability." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }) });

function IncomingQualityPage({ actorId, grn, inspection }: { actorId: string; grn?: string; inspection?: string }) {
  const [findings, setFindings] = useState<Record<string, string>>({});
  const qc = useQueryClient();
  const [overdueOnly, setOverdueOnly] = useState(false);
  const overdue = useQuery({
    queryKey: ["incoming_inspections", actorId, grn ?? "all", inspection ?? null, "overdue-count"],
    refetchInterval: 60000,
    queryFn: async () => {
      const query = supabase.from("incoming_inspections").select("id", { count: "exact", head: true });
      const { count, error } = await iqcQueue(query, grn, inspection, iqcCutoff(Date.now()));
      if (error || count === null) throw new Error("Inspection count unavailable");
      return count;
    },
  });
  const { data: inspections = [], isPending, isError, refetch } = useQuery({
    queryKey: ["incoming_inspections", actorId, grn ?? "all", inspection ?? null, overdueOnly],
    refetchInterval: overdueOnly ? 60000 : false,
    queryFn: async () => {
      const cutoff = overdueOnly ? iqcCutoff(Date.now()) : undefined;
      return readInventoryPages(async (from, to) => {
        const query = supabase.from("incoming_inspections")
          .select("id,updated_at,created_at,grn_id,vendor_id,status,findings,disposition_at,grn:goods_receipt_notes(id,grn_number),grn_item:goods_receipt_items(lot_number,quantity_received,location:locations(label),component:components(part_number))", { count: "exact" })
          .order("created_at", { ascending: overdueOnly }).order("id");
        const { data, count, error } = await iqcQueue(query, grn, inspection, cutoff).range(from, to);
        if (error) throw error;
        return { data, count };
      });
    },
  });
  async function refreshDisposition() {
    try {
      await Promise.all(
        ["ap-inbox", "finance-receipt-review", "supplier-metrics", "incoming_inspections", "grns", "supplier_ncrs", "inventory_lots", "inventory_lots_summary", "assign_held_lots", "assignable_parts"]
          .map((key) => qc.invalidateQueries({ queryKey: [key] }, { throwOnError: true })),
      );
    } catch {
      toast.error("Decision saved, but related records could not be refreshed.", {
        action: { label: "Retry refresh", onClick: () => void refreshDisposition() },
      });
    }
  }

  const mutation = useMutation({
    mutationFn: (input: { id: string; expected: string; sample?: IqcCounts; status: "HOLD" | "ACCEPTED" | "REJECTED"; findings: string | null }) =>
      updateIncomingInspection({ data: input }),
    onSuccess: async (_, { id }) => {
      setFindings((previous) => ({ ...previous, [id]: "" }));
      toast.success("Inspection decision recorded");
      await refreshDisposition();
    },
    onError: (error: Error) => {
      void qc.invalidateQueries({ queryKey: ["incoming_inspections"] });
      toast.error(error.message);
    },
  });

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold">Incoming quality</h1>
        <p className="text-sm text-muted-foreground">Received lots stay on quality hold until an inspection decision releases, holds, or rejects them.</p>
        {grn && <PermissionGate permission="inventory.view"><Button asChild variant="link" className="px-0"><Link to="/stores/inventory" search={{ grn }}>View receipt lots</Link></Button></PermissionGate>}
        {grn && <PermissionGate permission="procurement.view"><Button asChild variant="link" className="px-0"><Link to="/procurement/supplier-quality" search={{ grn }}>View supplier NCRs</Link></Button></PermissionGate>}
        {(grn || inspection) && <Button asChild variant="link" className="px-0"><Link to="/quality/incoming" search={{ grn: undefined, inspection: undefined }}>Show all inspections</Link></Button>}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
        <div className="flex-1">
          <p role="status" className={overdue.data ? "font-medium text-destructive" : "font-medium"}>
            {overdue.isError ? "Overdue count unavailable" : overdue.isPending ? "Checking queue…" :
              `Pending or held over ${iqcReviewHours} hours: ${overdue.data}`}
          </p>
          <p className="text-xs text-muted-foreground">From inspection creation, within the current selection. Review overdue lots with the QA lead.</p>
        </div>
        {overdue.isError && <Button variant="link" onClick={() => void overdue.refetch()}>Retry count</Button>}
        <Button variant="outline" aria-pressed={overdueOnly} onClick={() => setOverdueOnly(!overdueOnly)}>
          {overdueOnly ? "Show all statuses" : "Review overdue"}
        </Button>
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Inspection</TableHead><TableHead>GRN</TableHead><TableHead>Part / lot</TableHead><TableHead>Status</TableHead><TableHead>Decision</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {isPending || isError || !inspections.length ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  {isError ? <>Incoming inspections could not be loaded. <Button variant="link" onClick={() => void refetch()}>Retry</Button></>
                    : isPending ? "Loading inspections…" : overdueOnly ? "No overdue inspections in this selection." : (grn || inspection) ? "No accessible inspections match this source." : "No incoming inspections are awaiting review."}
                </TableCell>
              </TableRow>
            ) : inspections.map((item) => {
              const note = findings[item.id] ?? "";
              return (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.id.slice(0, 8)}<p className="text-xs text-muted-foreground">Queued {new Date(item.created_at).toLocaleString()}</p></TableCell>
                  <TableCell>
                    {item.grn ? <PermissionGate permission="procurement.view" fallback={item.grn.grn_number}>
                      <Link className="text-primary hover:underline" to="/procurement/inward" search={{ grn: item.grn.id, order: undefined }}>{item.grn.grn_number}</Link>
                      {item.status === "REJECTED" && <InspectionNcr actorId={actorId} item={item} />}
                      <Link className="block text-xs text-primary hover:underline" to="/procurement/supplier-quality" search={{ grn: item.grn.id }}>Supplier NCRs</Link>
                    </PermissionGate> : "—"}
                  </TableCell>
                  <TableCell>
                    <p>{item.grn_item?.component?.part_number ?? "—"}</p>
                    {item.grn_item && <p className="text-xs text-muted-foreground">
                      {item.grn_item.quantity_received} units received{item.grn_item.location?.label ? ` · ${item.grn_item.location.label}` : ""}
                    </p>}
                    {item.grn_item?.lot_number && <p className="text-xs text-muted-foreground">Lot {item.grn_item.lot_number}</p>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={item.status === "REJECTED" ? "destructive" : "secondary"}>{item.status}</Badge>
                    {item.disposition_at && <p className="mt-1 text-xs text-muted-foreground">{item.disposition_at.slice(0, 10)} UTC</p>}
                    {item.findings && <p className="mt-1 max-w-64 whitespace-pre-wrap text-sm">{item.findings}</p>}
                  </TableCell>
                  <TableCell>
                    {["PENDING", "HOLD", "REINSPECTION_REQUIRED"].includes(item.status) ? <PermissionGate permission="quality.edit">
                      <div className="min-w-56 space-y-2">
                        <Label htmlFor={`findings-${item.id}`}>Inspection findings (required to reject)</Label>
                        <Textarea id={`findings-${item.id}`} rows={2} maxLength={2000} value={note}
                          disabled={mutation.isPending}
                          onChange={(event) => setFindings((previous) => ({ ...previous, [item.id]: event.target.value }))} />
                        <IqcSample key={item.updated_at} received={item.grn_item?.quantity_received} disabled={mutation.isPending}>
                          {(sample, invalid) => <div className="flex flex-wrap gap-2">
                          {([{ status: "HOLD", label: "Hold", variant: "outline" },
                            { status: "ACCEPTED", label: "Accept", variant: "default" },
                            { status: "REJECTED", label: "Reject", variant: "destructive" }] as const).map((decision) => (
                            <Button key={decision.status} size="sm" variant={decision.variant} disabled={mutation.isPending || invalid || (decision.status === "REJECTED" && !note.trim())}
                              onClick={() => mutation.mutate({ id: item.id, expected: item.updated_at, sample, status: decision.status, findings: note.trim() || null })}>
                              {decision.label}
                            </Button>
                          ))}
                          </div>}
                        </IqcSample>
                      </div>
                    </PermissionGate> : "Reviewed"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
