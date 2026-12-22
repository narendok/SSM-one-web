import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/assignments")({
  head: () => ({ meta: [{ title: "Assignments — SSM One" }, { name: "description", content: "Component assignment and return tracking." }, { property: "og:title", content: "Assignments — SSM One" }, { property: "og:description", content: "Component assignment and return tracking." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AssignmentsPage,
});

function AssignmentsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [lotId, setLotId] = useState("");
  const [posting, setPosting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [returning, setReturning] = useState<any | null>(null);
  const [retQty, setRetQty] = useState(0);
  const [returnRequestKey, setReturnRequestKey] = useState("");

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["assignments_all", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assignments")
        .select("*, component:components(*), assignee:rd_members(*), location:locations(*)")
        .order("assigned_at", { ascending: false });
      if (error) throw error;
      return data as any[];
    },
  });

  const options = useQuery({
    queryKey: ["return_lots", user?.id, returning?.id],
    enabled: !!returning && !!user,
    retry: false,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("material_return_options", { _assignment_id: returning.id });
      if (error?.code === "PGRST202") return []; // Existing installations use the original RPC.
      if (error || !Array.isArray(data)) throw new Error("Lot lookup failed");
      return data as { id: string; label: string | null; outstanding: number }[];
    },
  });
  const lots = options.data ?? [];
  const selected = lots.find(lot => lot.id === lotId);
  const partial = returning && retQty < returning.quantity - returning.quantity_returned;
  const chooseLot = partial && lots.length > 1;

  async function returnRow(row: any, qty: number, requestKey: `${string}-${string}-${string}-${string}-${string}` = crypto.randomUUID()) {
    const { error } = await (supabase as any).rpc("post_material_return", {
      _assignment_id: row.id,
      _quantity: qty,
      _idempotency_key: requestKey,
    });
    if (error) throw error;
  }

  function refreshLists() {
    qc.invalidateQueries({ queryKey: ["assignments_all"] });
    for (const key of ["components", "return_lots", "inventory_lots", "inventory_lots_summary", "assign_held_lots", "assignable_parts"])
      void qc.invalidateQueries({ queryKey: [key] });
  }

  async function handleReturn() {
    if (!returning || posting || !navigator.onLine) return toast.error("Connect before returning stock.");
    const remaining = returning.quantity - returning.quantity_returned;
    if (!Number.isSafeInteger(retQty) || retQty <= 0 || retQty > remaining) return toast.error("Check the return quantity.");
    if (chooseLot && (!selected || retQty > selected.outstanding)) return toast.error("Return one lot at a time within its outstanding balance.");
    setPosting(true);
    try {
      const { data, error } = await (supabase as any).rpc(chooseLot ? "post_selected_lot_return" : "post_material_return", {
        _assignment_id: returning.id, _quantity: retQty, _idempotency_key: returnRequestKey,
        ...(chooseLot ? { _lot_id: lotId } : {}),
      });
      if (error || !data?.return_number) {
        if (["P0001", "22023", "42501"].includes(error?.code)) {
          toast.error(error.message);
          void options.refetch();
          return;
        }
        throw new Error();
      }
      toast.success(data.return_number + " · Returned " + retQty + " pcs");
      setReturning(null);
      refreshLists();
    } catch {
      setUncertain(true);
      toast.error("Return unconfirmed. Check the register before submitting another return.");
      refreshLists();
    } finally { setPosting(false); }
  }

  async function handleReturnBundle(bundle: any[]) {
    const pending = bundle.filter((r) => r.quantity - r.quantity_returned > 0);
    for (const r of pending) await returnRow(r, r.quantity - r.quantity_returned);
    toast.success(`Returned all ${pending.length} item${pending.length === 1 ? "" : "s"} in the bundle`);
    refreshLists();
  }

  const open = rows.filter((r) => r.status !== "returned");
  const closed = rows.filter((r) => r.status === "returned");

  const bundles: { key: string; rows: any[] }[] = [];
  for (const r of open) {
    const key = r.batch_id ?? `single-${r.id}`;
    const found = bundles.find((b) => b.key === key);
    if (found) found.rows.push(r);
    else bundles.push({ key, rows: [r] });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Assignments</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Parts currently out with the R&amp;D team.</p>
      </div>

      <div className="space-y-4">
        <div className="font-semibold">Open ({open.length})</div>
        {isLoading && <Card><div className="p-6 text-center text-muted-foreground">Loading…</div></Card>}
        {!isLoading && bundles.length === 0 && <Card><div className="p-6 text-center text-muted-foreground">Nothing out right now.</div></Card>}
        {bundles.map((b) => {
          const first = b.rows[0];
          const isBundle = b.rows.length > 1 || !!first.batch_id;
          return (
            <Card key={b.key}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
                <div className="text-sm">
                  <div className="font-medium">
                    {first.assignee?.name}
                    {first.project_name ? <span className="text-muted-foreground"> · {first.project_name}</span> : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {isBundle && first.batch_id ? <>Bundle #{String(first.batch_id).slice(0, 8)} · {b.rows.length} item{b.rows.length === 1 ? "" : "s"} · </> : null}
                    {format(new Date(first.assigned_at), "MMM d, p")}
                  </div>
                </div>
                {b.rows.length > 1 && (
                  <Button size="sm" variant="outline" onClick={() => handleReturnBundle(b.rows)}>Return all</Button>
                )}
              </div>
              <AssignTable rows={b.rows} isLoading={false} onReturn={(r) => { setLotId(''); setUncertain(false); setReturning(r); setRetQty(r.quantity - r.quantity_returned); setReturnRequestKey(crypto.randomUUID()); }} />
            </Card>
          );
        })}
      </div>

      <Card>
        <div className="p-4 border-b font-semibold">History ({closed.length})</div>
        <AssignTable rows={closed} isLoading={isLoading} />
      </Card>

      <Dialog open={!!returning} onOpenChange={(o) => !posting && !o && setReturning(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Return parts</DialogTitle>
          </DialogHeader>
          {returning && (
            <div className="space-y-3">
              <p className="text-sm">
                <strong>{returning.component?.name}</strong> assigned to{" "}
                <strong>{returning.assignee?.name}</strong>.<br />
                Outstanding: {returning.quantity - returning.quantity_returned} of {returning.quantity}
              </p>
              <Input aria-label="Return quantity" disabled={posting || uncertain} type="number" min={1} max={returning.quantity - returning.quantity_returned} value={retQty} onChange={(e) => setRetQty(Number(e.target.value))} />
            </div>
          )}
          {options.isError && <p role="alert">Unable to verify lots. <button onClick={() => void options.refetch()}>Retry</button></p>}
          {chooseLot && <label className="grid gap-2 text-sm">Returned lot · one per partial return
            <select value={lotId} disabled={posting || uncertain} className="rounded border bg-background p-2" onChange={event => setLotId(event.target.value)}>
              <option value="">Select actual lot</option>
              {lots.map(lot => <option key={lot.id} value={lot.id}>{lot.label || "Lot"} · {lot.id} · {lot.outstanding} outstanding</option>)}
            </select>
          </label>}
          {uncertain && <p role="alert">Unconfirmed request {returnRequestKey}. Reconcile in the register before starting another return.</p>}
          <DialogFooter>
            <Button variant="outline" disabled={posting} onClick={() => setReturning(null)}>Cancel</Button>
            <Button disabled={posting || uncertain || !options.isSuccess || options.isFetching || (chooseLot && !selected)} onClick={handleReturn}>Confirm return</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AssignTable({ rows, isLoading, onReturn }: { rows: any[]; isLoading: boolean; onReturn?: (r: any) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Component</TableHead>
          <TableHead>Assignee</TableHead>
          <TableHead>Project</TableHead>
          <TableHead className="text-right">Qty</TableHead>
          <TableHead className="text-right">Returned</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>When</TableHead>
          {onReturn && <TableHead></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading && <TableRow><TableCell colSpan={8} className="text-center py-6 text-muted-foreground">Loading…</TableCell></TableRow>}
        {!isLoading && rows.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-6 text-muted-foreground">Nothing here.</TableCell></TableRow>}
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <div className="font-medium">{r.component?.name}</div>
              <div className="text-xs text-muted-foreground font-mono">{r.component?.part_number}</div>
            </TableCell>
            <TableCell>{r.assignee?.name}<div className="text-xs text-muted-foreground">{r.assignee?.email}</div></TableCell>
            <TableCell>{r.project_name ?? "—"}</TableCell>
            <TableCell className="text-right font-semibold">{r.quantity}</TableCell>
            <TableCell className="text-right">{r.quantity_returned}</TableCell>
            <TableCell>
              {r.status === "returned" && <Badge className="bg-success text-success-foreground">Returned</Badge>}
              {r.status === "partial" && <Badge className="bg-warning text-warning-foreground">Partial</Badge>}
              {r.status === "assigned" && <Badge>Out</Badge>}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">{format(new Date(r.assigned_at), "MMM d, p")}</TableCell>
            {onReturn && (
              <TableCell><Button size="sm" variant="outline" onClick={() => onReturn(r)}>Return</Button></TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
