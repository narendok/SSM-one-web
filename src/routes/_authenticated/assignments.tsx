import { readAssignments } from "@/lib/assignment-pages";
import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { pendingReturn, postReturn, type ReturnRequest } from "@/lib/material-return";
import { useRef, useState } from "react";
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
  const [review, setReview] = useState<{ actor: string; items: any[] } | null>(null);
  const [lotId, setLotId] = useState("");
  const [posting, setPosting] = useState(false);
  const busy = useRef(false);
  const actor = user?.id ?? "";
  const staff = !!actor && !actor.startsWith("user-");
  let pending: ReturnRequest | null = null;
  let storageFailed = false;
  try { if (staff) pending = pendingReturn(sessionStorage, actor); }
  catch { storageFailed = true; }
  const locked = posting || !staff || !!pending || storageFailed;
  const [returning, setReturning] = useState<any | null>(null);
  const [retQty, setRetQty] = useState(0);
  const [returnRequestKey, setReturnRequestKey] = useState("");

  const { data: rows = [], isLoading, isFetching, isError } = useQuery({
    queryKey: ["assignments_all", user?.id],
    queryFn: async () => {
      return readAssignments(async (from, to) => {
        const { data, error, count } = await supabase
          .from("assignments")
          .select("*, component:components(*), assignee:rd_members(*), location:locations(*)", { count: "exact" })
          .order("assigned_at", { ascending: false })
          .order("id")
          .range(from, to);
        if (error) throw error;
        return { data, count };
      }) as Promise<any[]>;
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
  const latest = returning && rows.find(row => row.id === returning.id);
  const stale = returning && (!latest || latest.quantity !== returning.quantity || latest.quantity_returned !== returning.quantity_returned);
  const partial = returning && retQty < returning.quantity - returning.quantity_returned;
  const chooseLot = partial && lots.length > 1;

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
    await runReturns([{
      _assignment_id: returning.id, _quantity: retQty, _idempotency_key: returnRequestKey,
      ...(chooseLot ? { _lot_id: lotId } : {}),
    }]);
  }

  async function runReturns(requests: ReturnRequest[]) {
    if (busy.current || !staff || !requests.length) return;
    if (!navigator.onLine) return toast.error("Reconnect before returning stock.");
    busy.current = true;
    setPosting(true);
    const receipts: string[] = [];
    try {
      for (const request of requests) {
        if (!navigator.onLine) throw new Error("Connection lost");
        const number = await postReturn(sessionStorage, actor, request,
          (method, payload) => (supabase as any).rpc(method, payload));
        receipts.push(number);
      }
      toast.success("Return confirmed · " + receipts.join(", "));
      setReturning(null);
    } catch (error) {
      const failed = requests[receipts.length];
      const name = rows.find(row => row.id === failed._assignment_id)?.component?.name ?? failed._assignment_id;
      toast.error("Stopped at " + name + " · " + receipts.length + " of " + requests.length + " confirmed", {
        description: [receipts.join(", "), error instanceof Error ? error.message : "Check the register"].filter(Boolean).join(" · "),
        duration: Infinity, closeButton: true,
      });
      setReturning(null);
    } finally {
      busy.current = false;
      setPosting(false);
      refreshLists();
    }
  }

  function handleReturnBundle(bundle: any[]) {
    if (locked || isFetching || isError || changed) return;
    setReview(null);
    void runReturns(bundle.filter(row => row.quantity > row.quantity_returned).map(row => ({
      _assignment_id: row.id, _quantity: row.quantity - row.quantity_returned, _idempotency_key: crypto.randomUUID(),
    })));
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

  const current = review && bundles.find(b => b.key === review.items[0].batch_id)?.rows;
  const changed = !!review && (!current || current.length !== review.items.length ||
    review.items.some((item, index) => {
      const row = current[index];
      return row.id !== item.id || row.quantity !== item.quantity ||
        row.quantity_returned !== item.quantity_returned || row.status !== item.status ||
        row.component_id !== item.component_id || row.assignee_id !== item.assignee_id ||
        row.project_name !== item.project_name || !(row.quantity > row.quantity_returned);
    }));

  return (
    <div className="space-y-5">
      <Dialog open={!!review && review.actor === actor} onOpenChange={open => !open && setReview(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Review bundle return</DialogTitle></DialogHeader>
          <p className="text-sm">Each item posts separately. If one fails, earlier receipts remain confirmed.</p>
          <ul className="max-h-[45vh] space-y-2 overflow-auto text-sm">
            {review?.actor === actor && review.items.map(item => (
              <li key={item.id} className="border-b pb-2">
                <strong>{item.component?.name ?? item.id} · {item.quantity - item.quantity_returned} pcs</strong>
                <div>{item.component?.part_number} · {item.assignee?.name} · {item.project_name}</div>
              </li>
            ))}
          </ul>
          {(changed || isError) && <p role="alert">Bundle changed or unavailable. Close and review the latest assignments.</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReview(null)}>Cancel</Button>
            <Button disabled={locked || changed || isFetching || isError}
              onClick={() => review?.actor === actor && handleReturnBundle(review.items)}>Confirm bundle return</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {storageFailed && <p role="alert">Cannot read pending returns. Check tab storage before posting.</p>}
      {pending && <Card className="space-y-2 p-4 text-sm" role="alert">
        <p>Unconfirmed return · {pending._quantity} pcs · {rows.find(row => row.id === pending?._assignment_id)?.component?.name ?? pending._assignment_id}</p>
        {pending._lot_id && <p>Lot {pending._lot_id}</p>}
        <p className="break-all">Request {pending._idempotency_key}</p>
        <p>Check the register. Retry sends only this item with the original request ID. Review remaining items separately.</p>
        <Button disabled={posting} onClick={() => void runReturns([pending!])}>Retry original return</Button>
      </Card>}
      <div>
        <h1 className="text-2xl font-bold">Assignments</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Parts currently out with the R&amp;D team.</p>
      </div>

      <div className="space-y-4">
        <div className="font-semibold">Open ({open.length})</div>
        {isLoading && <Card><div className="p-6 text-center text-muted-foreground">Loading…</div></Card>}
        {isError && <p role="alert">Assignment refresh failed. <button onClick={refreshLists}>Retry refresh</button></p>}
        {!isError && !isLoading && bundles.length === 0 && <Card><div className="p-6 text-center text-muted-foreground">Nothing out right now.</div></Card>}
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
                  <Button size="sm" variant="outline" disabled={locked || isFetching || isError} onClick={() => setReview({ actor, items: b.rows })}>Return all</Button>
                )}
              </div>
              <AssignTable rows={b.rows} isLoading={false} onReturn={locked || isFetching || isError ? undefined : (r) => { setLotId(''); setReturning(r); setRetQty(r.quantity - r.quantity_returned); setReturnRequestKey(crypto.randomUUID()); }} />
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
              <Input aria-label="Return quantity" disabled={locked} type="number" min={1} max={returning.quantity - returning.quantity_returned} value={retQty} onChange={(e) => setRetQty(Number(e.target.value))} />
            </div>
          )}
          {(stale || isError) && <p role="alert">Close this dialog, refresh assignments and check the outstanding quantity again.</p>}
          {options.isError && <p role="alert">Unable to verify lots. <button onClick={() => void options.refetch()}>Retry</button></p>}
          {chooseLot && <label className="grid gap-2 text-sm">Returned lot · one per partial return
            <select value={lotId} disabled={locked} className="rounded border bg-background p-2" onChange={event => setLotId(event.target.value)}>
              <option value="">Select actual lot</option>
              {lots.map(lot => <option key={lot.id} value={lot.id}>{lot.label || "Lot"} · {lot.id} · {lot.outstanding} outstanding</option>)}
            </select>
          </label>}

          <DialogFooter>
            <Button variant="outline" disabled={posting} onClick={() => setReturning(null)}>Cancel</Button>
            <Button disabled={locked || stale || isError || isFetching || !options.isSuccess || options.isFetching || (chooseLot && !selected)} onClick={handleReturn}>Confirm return</Button>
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
