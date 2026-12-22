import { useQueryClient } from "@tanstack/react-query";
import { issueLimit, loadLotTotals } from "@/lib/inventory-lot-totals";
import { issueSchema, issueSlot, rememberIssue, validateIssueItems, type IssuePayload } from "@/lib/material-issue";
import { useAuth } from "@/hooks/useAuth";
import { useMemo, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Trash2, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchProjects } from "@/lib/projects";
import type { Component, Location, RDMember } from "@/lib/inventory";

function readIssueLots(ids: string[]) {
  return loadLotTotals((start, end) => (supabase as any).from("inventory_lots")
    .select("id,component_id,location_id,quality_status,quantity_available", { count: "exact" })
    .in("component_id", ids).order("id").range(start, end), true);
}

export type AssignablePart = Component & { locations: Location[] };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** One or more components to assign together as a bundle. */
  components: AssignablePart[];
  onSaved: (id: string) => void;
}

interface Line {
  part: AssignablePart;
  locationId: string;
  qty: number;
}

export function AssignDialog({ open, onOpenChange, components, onSaved }: Props) {
  const stockClient = useQueryClient();
  function refreshStock() {
    for (const key of ["assignments_all", "inventory_lots", "inventory_lots_summary", "assignable_parts", "assign_held_lots", "components"]) {
      void stockClient.invalidateQueries({ queryKey: [key] });
    }
    repaint(n => n + 1);
  }
  const [assigneeId, setAssigneeId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  const actor = user?.id ?? "";
  const busy = useRef(false);
  const [, repaint] = useState(0);
  let pending: IssuePayload | null = null;
  let storageError = false;
  try {
    if (actor) pending = issueSchema.nullable().parse(JSON.parse(sessionStorage.getItem(issueSlot(actor)) ?? "null"));
  } catch { storageError = true; }
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>(() =>
    components.map((c) => ({ part: c, locationId: c.locations[0]?.id ?? "", qty: 1 }))
  );

  const { data: members = [] } = useQuery({
    queryKey: ["rd_members"],
    queryFn: async () => {
      const { data } = await supabase.from("rd_members").select("*").eq("active", true).order("name");
      return (data ?? []) as RDMember[];
    },
  });

  const { data: projects = [] } = useQuery({ queryKey: ["projects"], queryFn: fetchProjects });

  const { data: projectTeam = [] } = useQuery({
    queryKey: ["project_team_members", projectId],
    enabled: !!projectId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("project_team_members")
        .select("id, employee_id, project_role, discipline, employee:employees(id, display_name, official_email)")
        .eq("project_id", projectId);
      if (error) return [];
      return (data ?? []) as any[];
    },
  });

  const partIds = useMemo(() => [...new Set(lines.map((line) => line.part.id))].sort(), [lines]);
  const qualityLots = useQuery({
    queryKey: ["assign_held_lots", actor, partIds],
    enabled: open && partIds.length > 0 && !!actor && !actor.startsWith("user-"),
    queryFn: () => readIssueLots(partIds),
  });

  const eligibleMembers = useMemo(() => {
    if (!projectId || projectTeam.length === 0) return members;
    const teamEmails = new Set(projectTeam.map((pt: any) => pt.employee?.official_email?.toLowerCase()).filter(Boolean));
    const teamNames = new Set(projectTeam.map((pt: any) => pt.employee?.display_name?.toLowerCase()).filter(Boolean));
    const matched = members.filter((m) => teamEmails.has(m.email.toLowerCase()) || teamNames.has(m.name.toLowerCase()));
    return matched.length > 0 ? matched : members;
  }, [members, projectId, projectTeam]);

  const { data: allParts = [] } = useQuery({
    queryKey: ["assignable_parts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("components")
        .select("*, locations(*)")
        .order("name")
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as AssignablePart[];
    },
  });

  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const chosen = new Set(lines.map((l) => l.part.id));
    return allParts
      .filter((p) => !chosen.has(p.id))
      .filter((p) => p.name.toLowerCase().includes(q) || p.part_number.toLowerCase().includes(q))
      .slice(0, 6);
  }, [search, allParts, lines]);

  function addLine(part: AssignablePart) {
    setLines((prev) => [...prev, { part, locationId: part.locations[0]?.id ?? "", qty: 1 }]);
    setSearch("");
  }

  function patch(idx: number, patchObj: Partial<Line>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patchObj } : l)));
  }

  async function handleAssign() {
    if (!assigneeId) return toast.error("Choose an R&D team member");
    if (lines.length === 0) return toast.error("Add at least one component");
    if (!qualityLots.isSuccess || qualityLots.isFetching) return toast.error("Wait for released stock to be verified");

    const balances = new Map<string, number>();
    for (const l of lines) {
      const loc = l.part.locations.find((x) => x.id === l.locationId);
      if (!loc) return toast.error(`Choose a location for ${l.part.name}`);
      const releasedQty = issueLimit(qualityLots.data, l.part.id, loc.id, loc.quantity);
      balances.set(l.part.id + "::" + l.locationId, releasedQty);
      if (!Number.isSafeInteger(l.qty) || l.qty <= 0) return toast.error(`${l.part.name}: enter a whole quantity of at least 1`);
      if (l.qty > releasedQty) {
        return toast.error(
          `${l.part.name}: only ${releasedQty} pcs are released for issue at this location. Check lot release and physical stock.`
        );
      }
    }

    const project = projects.find(p => p.id === projectId);
    const items = lines.map(line => ({ component_id: line.part.id, location_id: line.locationId, quantity: line.qty }));
    try { validateIssueItems(items, balances); }
    catch (error) { return toast.error((error as Error).message); }
    await postIssue({
      _assignee_id: assigneeId, _project_id: project?.id ?? null, _project_name: project?.name ?? null,
      _notes: notes.trim() || null, _items: items, _idempotency_key: crypto.randomUUID(),
    });
  }

  async function postIssue(request: IssuePayload) {
    if (busy.current) return;
    if (!navigator.onLine) return toast.error("Reconnect before posting. No issue was queued.");
    if (!actor || actor.startsWith("user-")) return toast.error("Material issue requires a signed-in staff account.");
    busy.current = true;
    setSaving(true);
    try {
      // A retry may already have consumed stock. Recover its existing receipt first.
      if (pending) {
        const receipt = await (supabase as any).from("material_issues").select("issue_number")
          .eq("request_key", request._idempotency_key).eq("issued_by", actor).maybeSingle();
        if (receipt.error) return toast.error("Cannot check the original issue. Reconcile the register before retrying.");
        if (receipt.data?.issue_number) {
          sessionStorage.removeItem(issueSlot(actor));
          toast.success(receipt.data.issue_number + ": existing issue confirmed");
          onSaved(request._items[0].component_id);
          return;
        }
      }
      const parts = [...new Set(request._items.map(item => item.component_id))];
      const bins = [...new Set(request._items.map(item => item.location_id))];
      try {
        const [lots, locations] = await Promise.all([
          readIssueLots(parts),
          supabase.from("locations").select("id,component_id,quantity").in("id", bins),
        ]);
        if (locations.error || locations.data.length !== bins.length) throw new Error("Incomplete location records");
        const current = new Map<string, number>();
        for (const bin of locations.data) {
          current.set(bin.component_id + "::" + bin.id, issueLimit(lots, bin.component_id, bin.id, bin.quantity));
        }
        validateIssueItems(request._items, current);
      } catch {
        void qualityLots.refetch();
        return toast.error("Cannot verify enough released stock. Check QC lots and bin balances before posting.");
      }
      rememberIssue(sessionStorage, actor, request);
      const { data, error } = await (supabase as any).rpc("post_material_issue", request);
      if (error || !data?.issue_number) {
        if (error?.code === "P0001" || error?.code === "42501" || error?.code === "22023") {
          sessionStorage.removeItem(issueSlot(actor));
        }
        void qualityLots.refetch();
        return toast.error(error?.message ?? "Material issue could not be confirmed.");
      }
      sessionStorage.removeItem(issueSlot(actor));
      toast.success(data.issue_number + ": material issue confirmed");
      onSaved(request._items[0].component_id);
    } catch {
      toast.error("Issue not confirmed. Check the issue register before retrying.");
    } finally {
      busy.current = false;
      setSaving(false);
      refreshStock();
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Controlled Material Issue</DialogTitle>
          <DialogDescription>
            Issue parts or wire harnesses to an active project team member from verified released stock.
          </DialogDescription>
        </DialogHeader>
        {storageError ? <p role="alert">Cannot read the pending issue. Check browser storage before posting.</p> :
          pending ? <div className="space-y-3 text-sm">
            <p role="alert">{saving ? "Confirming material issue…" : "Previous issue unconfirmed. Check the issue register before retrying this exact request."}</p>
            <p className="break-all">Request {pending._idempotency_key}</p>
            <p>{members.find(m => m.id === pending._assignee_id)?.name ?? pending._assignee_id} · {pending._project_name ?? "No project"}</p>
            <p>{pending._notes}</p>
            <ul>{pending._items.map((item, index) => <li key={index} className="break-all">
              {item.quantity} × {item.component_id} · Location {item.location_id}
            </li>)}</ul>
            <Button disabled={saving} onClick={() => void postIssue(pending!)}>Retry original issue</Button>
            <Button variant="outline" disabled={saving} onClick={() => {
              if (window.confirm("Have you reconciled this request in the issue register? This removes only the local retry record.")) {
                sessionStorage.removeItem(issueSlot(actor));
                refreshStock();
                onOpenChange(false);
              }
            }}>Clear after reconciliation</Button>
          </div> : <>


        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Linked Project</Label>
                <span className="text-[10px] text-muted-foreground">Scope authority</span>
              </div>
              <Select value={projectId} onValueChange={(pId) => { setProjectId(pId); setAssigneeId(""); }}>
                <SelectTrigger><SelectValue placeholder="Choose project" /></SelectTrigger>
                <SelectContent>
                  {projects.length === 0 && <div className="p-2 text-xs text-muted-foreground">No active projects found.</div>}
                  {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.code} — {p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Project-Team Recipient</Label>
                {projectId && projectTeam.length > 0 && (
                  <span className="text-[10px] text-primary font-medium">{eligibleMembers.length} authorized</span>
                )}
              </div>
              <Select value={assigneeId} onValueChange={setAssigneeId}>
                <SelectTrigger><SelectValue placeholder={projectId ? "Choose eligible team member" : "Select project first"} /></SelectTrigger>
                <SelectContent>
                  {eligibleMembers.length === 0 && <div className="p-2 text-xs text-muted-foreground">No active team members for this project.</div>}
                  {eligibleMembers.map((m) => {
                    const teamEntry = projectTeam.find((pt: any) =>
                      pt.employee?.official_email?.toLowerCase() === m.email.toLowerCase() ||
                      pt.employee?.display_name?.toLowerCase() === m.name.toLowerCase()
                    );
                    return (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} {teamEntry?.project_role ? `— ${teamEntry.project_role}` : m.role ? `— ${m.role}` : ""}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </div>

          {members.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm">
              <span className="text-muted-foreground">Create the responsible R&amp;D member before assigning this kit.</span>
              <Button asChild size="sm" variant="outline"><Link to="/rd-team">Create member</Link></Button>
            </div>
          )}

          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Bundle items ({lines.length})</Label>
            </div>
            {lines.length === 0 && <p className="text-xs text-muted-foreground">No items yet — search below to add parts.</p>}
            {lines.map((l, i) => {
              const loc = l.part.locations.find((x) => x.id === l.locationId);
              return (
                <div key={l.part.id} className="grid grid-cols-1 gap-2 border-b pb-2 last:border-b-0 last:pb-0 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{l.part.name}</div>
                    <div className="truncate font-mono text-xs text-muted-foreground">{l.part.part_number}</div>
                  </div>
                  <Select value={l.locationId} onValueChange={(v) => patch(i, { locationId: v, qty: 1 })}>
                    <SelectTrigger className="w-full sm:w-[220px]"><SelectValue placeholder="Location" /></SelectTrigger>
                    <SelectContent>
                      {l.part.locations.length === 0 && <div className="p-2 text-xs text-muted-foreground">No stock locations</div>}
                      {l.part.locations.map((x) => (
                        <SelectItem key={x.id} value={x.id}>{x.location_type} — {x.label} ({x.quantity} physical · {qualityLots.isSuccess ? issueLimit(qualityLots.data, l.part.id, x.id, x.quantity) : "—"} issuable)</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    className="w-full sm:w-20"
                    min={1}
                    max={loc && qualityLots.isSuccess ? issueLimit(qualityLots.data, l.part.id, loc.id, loc.quantity) : 0}
                    value={l.qty}
                    onChange={(e) => patch(i, { qty: Number(e.target.value) })}
                  />
                  <Button variant="ghost" size="icon" aria-label={`Remove ${l.part.name}`} onClick={() => setLines((prev) => prev.filter((_, x) => x !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}

            <div className="relative pt-1">
              <Input placeholder="Add another part — search name or part number" value={search} onChange={(e) => setSearch(e.target.value)} />
              {results.length > 0 && (
                <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
                  {results.map((p) => (
                    <button
                      key={p.id}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                      onClick={() => addLine(p)}
                    >
                      <span className="truncate">{p.name} <span className="font-mono text-xs text-muted-foreground">{p.part_number}</span></span>
                      <Plus className="h-4 w-4 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5"><Label className="text-xs">Notes</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          {lines.length > 0 && qualityLots.isError && (
            <p role="alert" className="text-sm text-destructive">
              Released stock could not be verified.
              <Button variant="link" type="button" onClick={() => void qualityLots.refetch()}>Retry</Button>
            </p>
          )}
          {lines.length > 0 && qualityLots.isFetching && <p className="text-sm text-muted-foreground">Checking released stock…</p>}
          <Button onClick={handleAssign} disabled={saving || !qualityLots.isSuccess || qualityLots.isFetching}>{saving ? "Assigning…" : lines.length > 1 ? `Assign ${lines.length} items` : "Assign"}</Button>
        </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  );
}
