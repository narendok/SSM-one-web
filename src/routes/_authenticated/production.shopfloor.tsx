import { latestEol } from "@/lib/production-eol";
import { useAuth } from "@/hooks/useAuth";
import { readInventoryPages } from "@/lib/assignment-pages";
import { shopFloorError, unitResults, unitReceipt, matchesUnitReceipt } from "@/lib/shop-floor";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCheck, Play, TestTube2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { recordPhase7UnitExecution, recordPhase7UnitInspection, recordPhase7UnitTest } from "@/lib/production.functions";
import { PermissionGate } from "@/components/PermissionGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/production/shopfloor")({
  component: ShopFloorPage,
  head: () => ({ meta: [{ title: "Shop floor — SSM One" }, { name: "description", content: "Record serialized unit execution, in-process inspection, and test evidence." }, { property: "og:title", content: "Shop floor — SSM One" }, { property: "og:description", content: "Controlled production execution and unit traceability." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
});

const sb = supabase as any;
const pretty = (value: string) => value.replaceAll("_", " ");

function ShopFloorPage() {
  const qc = useQueryClient();
  const [unit, setUnit] = useState<any | null>(null);
  const [eolUnit, setEolUnit] = useState<{id: string; serial_number: string} | null>(null);
  const [mode, setMode] = useState<"execution" | "inspection" | "test">("execution");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const roster = useQuery({
    queryKey: ["production_units_shop_floor"],
    retry: false,
    queryFn: () => readInventoryPages<{
      id: string; work_order_id: string; current_step_id: string | null;
      serial_number: string; unit_status: string;
      work_order: { work_order_number: string; product_name: string; route_id: string | null } | null;
      current_step: { name: string; step_number: number } | null;
    }>(async (from, to) => {
      const result = await sb.from("production_units")
        .select("id,work_order_id,current_step_id,serial_number,unit_status,work_order:work_orders(work_order_number,product_name,route_id),current_step:production_route_steps(name,step_number)", { count: "exact" })
        .order("created_at", { ascending: false }).order("id").range(from, to);
      if (result.error) throw result.error;
      return result;
    }),
  });
  const units = roster.data ?? [];
  const term = search.trim().toLowerCase();
  const filtered = units.filter(item => (!status || item.unit_status === status) &&
    (!term || [item.serial_number, item.work_order?.work_order_number, item.work_order?.product_name, item.current_step?.name]
      .some(value => value?.toLowerCase().includes(term))));
  const limit = 50;
  const last = Math.max(0, Math.ceil(filtered.length / limit) - 1);
  const current = Math.min(page, last);
  const visible = filtered.slice(current * limit, (current + 1) * limit);
  const stats = useMemo(() => ({ active: units.filter((item) => ["IN_PROCESS", "TESTING"].includes(item.unit_status)).length, hold: units.filter((item) => item.unit_status === "HOLD").length, passed: units.filter((item) => item.unit_status === "PASSED").length }), [units]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["production_units_shop_floor"] }); qc.invalidateQueries({ queryKey: ["work_orders"] }); };
  if (roster.isPending) return <p role="status" className="p-6">Loading shop floor…</p>;
  if (roster.isError && !unit && !eolUnit) return <div role="alert" className="space-y-3 p-6">
    <p>Could not verify the full shop-floor list. Refresh before recording work.</p>
    <Button onClick={() => roster.refetch()} disabled={roster.isFetching}>Retry</Button>
  </div>;
  return <div className="space-y-4 p-4 md:p-6"><div className="flex items-center gap-2"><div className="flex-1"><h1 className="text-xl font-semibold">Shop floor</h1><p className="text-sm text-muted-foreground">Capture execution, inspection, and test evidence against serialized production units.</p></div></div><div className="grid gap-3 sm:grid-cols-3"><Stat label="Active units" value={stats.active} icon={<Play className="size-4" />} /><Stat label="On hold" value={stats.hold} icon={<ClipboardCheck className="size-4" />} /><Stat label="Passed test" value={stats.passed} icon={<CheckCircle2 className="size-4" />} /></div>
  <div className="flex flex-wrap items-center gap-2">
    <Input className="max-w-md" aria-label="Find production units" placeholder="Serial, work order, product or step"
      value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
    <select aria-label="Unit status" className="h-9 rounded-md border bg-background px-2 text-sm"
      value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}>
      <option value="">All statuses</option>
      {[...new Set(units.map(item => item.unit_status))].sort().map(value =>
        <option key={value} value={value}>{pretty(value)}</option>)}
    </select>
    <span role="status" className="text-sm text-muted-foreground">{filtered.length} of {units.length} units</span>
    <Button variant="outline" disabled={roster.isFetching} onClick={() => roster.refetch()}>Refresh</Button>
  </div>
  <Card className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Serial number</TableHead><TableHead>Work order</TableHead><TableHead>Current step</TableHead><TableHead>Unit status</TableHead><TableHead>Record</TableHead></TableRow></TableHeader><TableBody>{!filtered.length ? <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">{units.length ? "No matching units." : "No serialized units are available yet."}</TableCell></TableRow> : visible.map((item) => <TableRow key={item.id}><TableCell className="font-medium">{item.serial_number}</TableCell><TableCell><div>{item.work_order?.work_order_number ?? "—"}</div><div className="text-xs text-muted-foreground">{item.work_order?.product_name ?? ""}</div></TableCell><TableCell>{item.current_step ? `${item.current_step.step_number}. ${item.current_step.name}` : "Not started"}</TableCell><TableCell><Badge variant={item.unit_status === "FAILED" || item.unit_status === "SCRAPPED" ? "destructive" : "secondary"}>{pretty(item.unit_status)}</Badge></TableCell><TableCell><div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" onClick={() => { setMode("execution"); setUnit(item); }}>Execute</Button><Button size="sm" variant="outline" onClick={() => { setMode("inspection"); setUnit(item); }}>Inspect</Button><Button size="sm" onClick={() => { setMode("test"); setUnit(item); }}>Test</Button><PermissionGate permission="production.approve"><Button size="sm" variant="outline" onClick={() => setEolUnit(item)}>Review EOL</Button></PermissionGate></div></TableCell></TableRow>)}</TableBody></Table></Card>
  {last > 0 && <div className="flex items-center justify-end gap-3 text-sm">
    <Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>Previous</Button>
    Page {current + 1} of {last + 1}
    <Button size="sm" variant="outline" disabled={current === last} onClick={() => setPage(current + 1)}>Next</Button>
  </div>}
  <RecordUnitDialog key={JSON.stringify([mode, unit?.id])} unit={unit} mode={mode} onOpenChange={(open) => { if (!open) setUnit(null); }} onSaved={() => { refresh(); setUnit(null); }} />{eolUnit && <EolApprovalDialog key={eolUnit.id} unit={eolUnit} onClose={() => setEolUnit(null)} />}</div>;
}

function Stat({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) { return <Card className="p-4"><div className="flex items-center gap-2 text-sm text-muted-foreground">{icon}{label}</div><p className="mt-1 text-2xl font-semibold">{value}</p></Card>; }

function RecordUnitDialog({ unit, mode, onOpenChange, onSaved }: { unit: any | null; mode: "execution" | "inspection" | "test"; onOpenChange: (open: boolean) => void; onSaved: () => void }) {
  const [result, setResult] = useState(mode === "execution" ? "STARTED" : ""); const [testType, setTestType] = useState("Functional test"); const [notes, setNotes] = useState("");
  const [hardware, setHardware] = useState("");
  const [firmware, setFirmware] = useState("");
  const eol = mode === "test" && testType.trim().toUpperCase() === "EOL";
  const build = eol ? { hardware, firmware, testType: "EOL" } : { testType };
  const routeId = unit?.work_order?.route_id;
  const needsStep = mode !== "test" && Boolean(unit);
  const steps = useQuery({
    queryKey: ["production_steps", routeId, unit?.current_step_id],
    enabled: needsStep && Boolean(routeId),
    retry: false,
    queryFn: async () => {
      let query = sb.from("production_route_steps").select("id,name,step_number")
        .eq("route_id", routeId).eq("is_active", true);
      if (unit.current_step_id) query = query.eq("id", unit.current_step_id);
      const { data, error } = await query.order("step_number").order("id").limit(1).maybeSingle();
      if (error) throw error;
      return data as { id: string; name: string; step_number: number } | null;
    },
  });
  const step = steps.data;
  const options = unitResults[mode];
  const blocked = !options.includes(result) || (mode === "test" ? !testType.trim()
    : !routeId || !step || steps.isFetching || steps.isError);
  const [receipt, setReceipt] = useState<ReturnType<typeof unitReceipt> | null>(null);
  const mutation = useMutation({
    retry: false,
    mutationFn: async () => {
      let pending = receipt;
      if (!pending) {
        if (!unit || blocked) throw new Error("Check the route step and result.");
        const stepId = step?.id;
        const write = async () => {
          if (mode === "execution") return recordPhase7UnitExecution({ data: { workOrderId: unit.work_order_id, unitId: unit.id, routeStepId: stepId, status: result as "STARTED" | "COMPLETED" | "HOLD" | "REWORK", notes } });
          if (mode === "inspection") return recordPhase7UnitInspection({ data: { workOrderId: unit.work_order_id, unitId: unit.id, routeStepId: stepId, result: result as "PASS" | "HOLD" | "FAIL" | "REWORK", findings: notes } });
          return recordPhase7UnitTest({ data: { workOrderId: unit.work_order_id, unitId: unit.id, ...build, result: result as "PASS" | "FAIL" | "INCONCLUSIVE", notes } });
        };
        const id = await write();
        pending = unitReceipt(mode, { id, unitId: unit.id, workOrderId: unit.work_order_id, result, stepId, ...build, notes });
        setReceipt(pending);
      }
      try {
        const { data, error } = await sb.from(pending.table).select(pending.columns)
          .eq("id", pending.id).maybeSingle();
        if (error || !matchesUnitReceipt(pending, data)) throw new Error();
      } catch {
        throw new Error("A record ID was returned, but the saved details could not be verified. Check again before entering another record.");
      }
    },
    onSuccess: () => {
      toast.success("Record saved and verified");
      onSaved();
    },
    onError: (error: Error) => toast.error(shopFloorError(error.message)),
  });
  const title = mode === "execution" ? "Record shop-floor execution" : mode === "inspection" ? "Record in-process inspection" : "Record unit test";
  return <Dialog open={Boolean(unit)} onOpenChange={open => { if (!mutation.isPending) onOpenChange(open); }}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{unit?.serial_number ?? ""}</DialogDescription></DialogHeader><div className="grid gap-4 py-2">
    {needsStep && <div className="text-sm" role="status">
      {!routeId ? "No route assigned. Check the work order." : steps.isFetching ? "Checking active step…"
        : steps.isError || !step ? <>Active step unavailable. <Button variant="outline" size="sm" onClick={() => steps.refetch()}>Retry</Button></>
        : <>Step {step.step_number} · {step.name}</>}
    </div>}
    {mutation.isError && <p role="alert" className="text-sm text-destructive">{shopFloorError(mutation.error.message)}</p>}
    {receipt && <p className="break-all text-sm">Record ID · {receipt.id}</p>}
    {mode === "test" && <div className="grid gap-2"><Label>Test type</Label><Input aria-label="Test type" disabled={mutation.isPending || !!receipt} value={testType} onChange={(event) => setTestType(event.target.value)} />
      {!eol && <Button variant="outline" disabled={mutation.isPending || !!receipt} onClick={() => setTestType("EOL")}>Record EOL test</Button>}
      {eol && <fieldset className="grid gap-2" disabled={mutation.isPending || !!receipt}>
        <legend className="text-sm font-medium">As-built revisions · DEL-07</legend>
        <p className="text-xs text-muted-foreground">Enter verified unit revisions only. Leave unknown values blank.</p>
        <Label htmlFor="hw-revision">Hardware revision</Label>
        <Input id="hw-revision" maxLength={120} value={hardware} onChange={event => setHardware(event.target.value)} />
        <Label htmlFor="fw-revision">Firmware revision</Label>
        <Input id="fw-revision" maxLength={120} value={firmware} onChange={event => setFirmware(event.target.value)} />
      </fieldset>}
    </div>}<div className="grid gap-2"><Label>Result</Label><Select disabled={mutation.isPending || !!receipt} value={result} onValueChange={setResult}><SelectTrigger aria-label="Result"><SelectValue placeholder="Select result" /></SelectTrigger><SelectContent>{options.map((option) => <SelectItem value={option} key={option}>{pretty(option)}</SelectItem>)}</SelectContent></Select></div><div className="grid gap-2"><Label>Notes</Label><Textarea disabled={mutation.isPending || !!receipt} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Findings, evidence, or handover note" /></div></div><DialogFooter><Button variant="outline" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>{receipt ? "Close" : "Cancel"}</Button><Button disabled={mutation.isPending || (!receipt && blocked)} onClick={() => mutation.mutate()}><TestTube2 className="size-4" /> {receipt ? "Verify again" : "Save record"}</Button></DialogFooter></DialogContent></Dialog>;
}
function EolApprovalDialog({ unit, onClose }: { unit: { id: string; serial_number: string }; onClose: () => void }) {
  const { user } = useAuth();
  const [review, setReview] = useState({ id: "", note: "" });
  const [receipt, setReceipt] = useState("");
  const test = useQuery({
    queryKey: ["production-eol-review", user?.id, unit.id],
    enabled: Boolean(user),
    retry: false,
    queryFn: async () => {
      return latestEol(unit.id);
    },
  });
  const current = test.isSuccess ? test.data : null;
  const note = current?.id === review.id ? review.note : "";
  const approved = Boolean(current?.approved_at && current.approved_by);
  const reason = !current ? "" : current.result !== "PASS" ? "A passing retest is required."
    : Boolean(current.approved_at) !== Boolean(current.approved_by) ? "Incomplete approval record. Contact QA."
    : approved ? "Approved" : !current.tested_by ? "Test operator missing."
    : current.tested_by === user?.id ? "Another reviewer must approve your test."
    : !(Date.parse(current.tested_at) <= Date.now()) ? "Check the recorded test time." : "";
  const approval = useMutation({
    retry: false,
    mutationFn: async (testId: string) => {
      if (reason || !note.trim() || current?.id !== testId || test.isFetching || receipt === testId)
        throw new Error("Review the latest EOL evidence first.");
      const { data, error } = await sb.rpc("approve_production_eol_test", {
        p_unit: unit.id, p_test: testId, p_note: note.trim(),
      });
      if (error?.code === "PGRST202") throw new Error("EOL approval is unavailable in this environment.");
      if (error || data !== testId) throw new Error(error?.message ?? "Approval could not be confirmed.");
      setReceipt(testId);
      const latest = await test.refetch();
      if (!latest.isSuccess || latest.data?.id !== testId || latest.data.approved_by !== user?.id || !latest.data.approved_at)
        throw new Error("Approval returned an ID. Refresh the latest evidence before taking further action.");
      toast.success("EOL approval verified");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !approval.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Review EOL test</DialogTitle>
          <DialogDescription>{unit.serial_number}</DialogDescription>
        </DialogHeader>
        {test.isPending && <p>Loading EOL evidence…</p>}
        {test.isError && <p role="alert">EOL evidence is unavailable.</p>}
        {test.isSuccess && !current && <p>No recorded EOL test for this unit.</p>}
        {current && <>
          <p>{current.result} · {new Date(current.tested_at).toLocaleString()}</p>
          <p className="break-words text-sm">{current.notes || "No test notes recorded."}</p>
          <details><summary className="cursor-pointer">Measurements</summary>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(current.measured_data, null, 2) ?? "No measurements"}</pre>
          </details>
          {reason && <p role="status">{reason}</p>}
          {!reason && receipt !== current.id && <>
            <Label htmlFor="production-eol-note">Review note</Label>
            <Textarea id="production-eol-note" maxLength={2000} disabled={approval.isPending}
              value={note} onChange={event => setReview({ id: current.id, note: event.target.value })} />
            <Button disabled={!note.trim() || approval.isPending || test.isFetching} onClick={() => approval.mutate(current.id)}>
              Approve EOL test
            </Button>
          </>}
        </>}
        {approval.isError && !approved && <p role="alert">{approval.error.message}</p>}
        <Button variant="outline" disabled={test.isFetching || approval.isPending} onClick={() => void test.refetch()}>Refresh evidence</Button>
      </DialogContent>
    </Dialog>
  );
}
