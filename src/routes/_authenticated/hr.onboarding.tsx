import { AssignITStep } from "@/components/hr/AssignITStep";
import { useAuth } from "@/hooks/useAuth";
import { useState } from "react";
import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { CheckCircle2, ClipboardPlus, Plus } from "lucide-react";
import { PermissionGate } from "@/components/PermissionGate";
import { AddOnboardingItemDialog, CreateOnboardingPlanDialog } from "@/components/hr/OnboardingPlanDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchEmployeeOnboardingOverview, fetchOnboardingOverview, type HrOnboardingPlan } from "@/lib/hr";
import { onboardingDueState } from "@/lib/hr-onboarding-dates";
import { updateEmployeeOnboardingItem } from "@/lib/hr.functions";
export const Route = createFileRoute("/_authenticated/hr/onboarding")({ head: () => ({ meta: [{ title: "Onboarding — SSM One" }, { name: "description", content: "Create reusable onboarding plans and clear joiner responsibilities." }, { property: "og:title", content: "Onboarding — SSM One" }, { property: "og:description", content: "Create reusable onboarding plans and clear joiner responsibilities." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }), validateSearch: (search: Record<string, unknown>) => ({ onboarding: z.string().uuid().optional().catch(undefined).parse(search.onboarding) }), component: OnboardingPage });
function OnboardingPage() { const { onboarding } = Route.useSearch(); const { user } = useAuth(); if (!user) return null; return <PermissionGate permission="training.manage" fallback={<p className="text-sm text-muted-foreground">You do not have access to onboarding administration.</p>}><OnboardingWorkspace key={user.id + (onboarding ?? "all")} actorId={user.id} onboardingId={onboarding} /></PermissionGate>; }
function OnboardingWorkspace({ actorId, onboardingId }: { actorId: string; onboardingId?: string }) { const [planOpen, setPlanOpen] = useState(false); const [itemPlan, setItemPlan] = useState<HrOnboardingPlan | null>(null); const queryClient = useQueryClient(); const updateItem = useServerFn(updateEmployeeOnboardingItem); const overview = useQuery({ queryKey: ["hr_onboarding", actorId], queryFn: fetchOnboardingOverview }); const activeOnboardings = useQuery({ queryKey: ["hr_employee_onboarding", actorId, onboardingId ?? "all"], queryFn: () => fetchEmployeeOnboardingOverview(onboardingId) }); const completion = useMutation({
    mutationFn: async (itemId: string) => {
      const saved = await updateItem({ data: { itemId, status: "completed" } });
      if (saved.id !== itemId || saved.status !== "completed") throw new Error("The step completion was not confirmed.");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["hr_employee_onboarding"] });
      toast.success("Onboarding step completed");
    },
    onError: (error: Error) => {
      void queryClient.invalidateQueries({ queryKey: ["hr_employee_onboarding"] });
      toast.error(error.message);
    },
  });
  const finalize = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "welcome_kit_ready" | "complete" | "restore_checklist" }) => {
      const client = supabase as unknown as {
        rpc(name: "finalize_employee_onboarding", args: { p_onboarding: string; p_action: string }):
          PromiseLike<{ data: string | null; error: { message: string } | null }>;
      };
      const { data, error } = await client.rpc("finalize_employee_onboarding", { p_onboarding: id, p_action: action });
      if (error || data !== (action === "complete" ? "completed" : action === "restore_checklist" ? "checklist_restored" : "ready")) {
        throw new Error(error?.message ?? "The onboarding update could not be confirmed.");
      }
    },
    onSuccess: async (_, { action }) => {
      await queryClient.invalidateQueries({ queryKey: ["hr_employee_onboarding"] });
      toast.success(action === "complete" ? "Onboarding completed" : action === "restore_checklist" ? "Checklist restored" : "Welcome kit prepared");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  if (activeOnboardings.isError || (!onboardingId && overview.isError)) {
    return <p role="alert">Unable to load complete onboarding records.
      <Button variant="link" onClick={() => {
        void activeOnboardings.refetch();
        if (!onboardingId) void overview.refetch();
      }}>Retry</Button>
    </p>;
  }
  return <div className="space-y-6"><div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"><div><p className="text-sm font-medium text-primary">People operations</p><h1 className="mt-1 text-2xl font-semibold">Onboarding</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Build consistent joiner plans across HR, managers, IT, and employees.</p></div>{!onboardingId && <Button onClick={() => setPlanOpen(true)}><Plus className="size-4" /> New plan</Button>}</div>{onboardingId && <Button asChild variant="link"><Link to="/hr/onboarding" search={{ onboarding: undefined }}>Show all onboarding records</Link></Button>}{activeOnboardings.isPending && <p role="status">Loading onboarding…</p>}{onboardingId && activeOnboardings.isSuccess && !activeOnboardings.data.length && <p>This onboarding record is unavailable.</p>}{activeOnboardings.isSuccess && activeOnboardings.data?.length ? <section className="space-y-3"><div><h2 className="text-lg font-semibold">Active joiners</h2><p className="text-sm text-muted-foreground">Track welcome kits and assigned onboarding steps.</p></div><div className="grid gap-4 xl:grid-cols-2">{activeOnboardings.data.map((onboarding) => <Card key={onboarding.id}><CardHeader><div className="flex items-start justify-between gap-3"><div><CardTitle>{onboarding.employee?.display_name ?? "Employee"}</CardTitle><CardDescription>{onboarding.plan?.name ?? "Custom onboarding"} · Welcome kit: {onboarding.welcome_kit_status.replace(/_/g, " ")}</CardDescription></div><Badge variant="secondary">{onboarding.status.replace(/_/g, " ")}</Badge></div></CardHeader><CardContent className="space-y-3">{onboarding.checklistIncomplete && <p role="alert" className="text-sm font-medium">The plan checklist is missing. Review this record before completing onboarding.</p>}{onboarding.items.map((item) => <div key={item.id} className="flex items-start justify-between gap-3 border-l-2 border-primary/30 pl-3"><div><p className="text-sm font-medium">{item.title}</p><p className="text-xs text-muted-foreground">{item.owner_kind === "manager" && item.owner_user_id === null ? "Reporting manager unassigned" : item.owner_kind} · {item.due_date ?? "No due date"}</p>{item.owner_kind === "it" && onboarding.status === "in_progress" && ["pending","in_progress"].includes(item.status) && <AssignITStep key={item.owner_user_id ?? "unassigned"} item={item} actorId={actorId} />}{onboarding.status === "in_progress" && onboardingDueState(item.due_date, item.status) === "overdue" && <Badge variant="destructive">Overdue</Badge>}</div><Button size="sm" variant="outline" disabled={item.status === "completed" || onboarding.status !== "in_progress" || completion.isPending || finalize.isPending} onClick={() => completion.mutate(item.id)}>{item.status === "completed" ? "Completed" : completion.isPending && completion.variables === item.id ? "Saving…" : "Complete"}</Button></div>)}{!onboarding.checklistIncomplete && !onboarding.items.length && <p className="text-sm text-muted-foreground">No steps were copied from the selected plan.</p>}
      {onboarding.status === "in_progress" && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {onboarding.checklistIncomplete && <Button variant="outline" size="sm"
            disabled={completion.isPending || finalize.isPending}
            onClick={() => finalize.mutate({ id: onboarding.id, action: "restore_checklist" })}>
            Restore missing checklist steps
          </Button>}
          {onboarding.welcome_kit_status === "pending" && <Button variant="outline" size="sm"
            disabled={completion.isPending || finalize.isPending}
            onClick={() => finalize.mutate({ id: onboarding.id, action: "welcome_kit_ready" })}>
            Mark welcome kit prepared
          </Button>}
          <Button size="sm" disabled={completion.isPending || finalize.isPending ||
            onboarding.checklistIncomplete || !["not_required", "prepared", "issued", "ready"].includes(onboarding.welcome_kit_status) ||
            onboarding.items.some((item) => item.is_required && item.status !== "completed")}
            onClick={() => finalize.mutate({ id: onboarding.id, action: "complete" })}>
            Complete onboarding
          </Button>
        </div>
      )}</CardContent></Card>)}</div></section> : null}{!onboardingId && <section className="space-y-3"><div><h2 className="text-lg font-semibold">Reusable plans</h2><p className="text-sm text-muted-foreground">Define the standard steps before a candidate becomes a joiner.</p></div><div className="grid gap-4 xl:grid-cols-2">{overview.data?.map((plan) => <Card key={plan.id}><CardHeader><div className="flex items-start justify-between gap-3"><div><CardTitle>{plan.name}</CardTitle><CardDescription>{plan.description ?? "Reusable onboarding path"}</CardDescription></div><Badge variant="outline">{plan.items?.length ?? 0} steps</Badge></div></CardHeader><CardContent className="space-y-3">{plan.items?.map((item) => <div key={item.id} className="flex gap-3 border-l-2 border-primary/30 pl-3"><CheckCircle2 className="mt-0.5 size-4 text-primary" /><div><p className="text-sm font-medium">{item.title} {item.is_required && <span className="text-xs text-muted-foreground">Required</span>}</p><p className="text-xs text-muted-foreground">{item.owner_kind} · Day {item.due_offset_days}</p>{item.description && <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>}</div></div>)}{!plan.items?.length && <p className="text-sm text-muted-foreground">No steps yet.</p>}<Button variant="outline" size="sm" onClick={() => setItemPlan(plan)}><ClipboardPlus className="size-4" /> Add step</Button></CardContent></Card>)}{overview.isPending && <p role="status">Loading plans…</p>}{overview.isSuccess && !overview.data.length && <p className="text-sm text-muted-foreground">No active onboarding plans yet.</p>}</div></section>}<CreateOnboardingPlanDialog open={planOpen} onOpenChange={setPlanOpen} /><AddOnboardingItemDialog plan={itemPlan} open={Boolean(itemPlan)} onOpenChange={(open) => { if (!open) setItemPlan(null); }} /></div>; }
