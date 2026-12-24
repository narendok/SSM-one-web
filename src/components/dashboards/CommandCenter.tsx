import { PersonalOnboarding } from "./PersonalOnboarding";
import { InterviewQueueCard } from "./InterviewQueueCard";
import { MyRecentExpenses } from "./MyRecentExpenses";
import { ExpenseReviewQueue } from "@/components/dashboards/ExpenseReviewQueue";
import { ExpenseYearDashboard } from "./ExpenseYearDashboard";
import { FinanceSchedule } from "./FinanceSchedule";
import { IncomingReviewCard } from "./IncomingReviewCard";
import { PurchaseQueueLink } from "./PurchaseQueueLink";
import { personalWorkPulse } from "@/lib/personal-work-pulse";
import { refreshTaskViews } from "@/lib/refresh-task-views";
import { ComplaintQueueLink } from "./ComplaintQueueLink";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, ChevronDown, FileText, Layers3, Loader2, UserRound, UsersRound, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { taskAssigneeLabel, fetchCanonicalDepartments, fetchTasks, OPEN_TASK_STATUSES, updateTask, type CanonicalDepartment, type ProjectTask } from "@/lib/tasks";
import { departmentWorkTarget } from "@/lib/department-workspace";
import { groupWorkspaceTasks, taskDueLabel } from "@/lib/task-workspace";
import { workspaceForDepartment } from "@/lib/department-workspace-navigation";
import { readWorkspaceDepartmentId, setWorkspaceDepartmentId, WORKSPACE_CONTEXT_EVENT } from "@/lib/workspace-context";
import { useAuth } from "@/hooks/useAuth";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { departmentDashboardKey, fetchDepartmentAvailability, fetchDepartmentDashboard, type DashboardDepartment } from "@/lib/department-dashboard";

export function CommandCenter() {
  const { role, permissions, user } = useAuth();
  const tasks = useQuery({ queryKey: ["command-center-tasks", user?.id], queryFn: () => fetchTasks(), enabled: Boolean(user?.id) });
  const departments = useQuery({ queryKey: ["active-departments"], queryFn: fetchCanonicalDepartments });
  const isAdmin = role === "admin";
  const availableDepartments = departments.data ?? [];
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string | null>(() => readWorkspaceDepartmentId() ?? (isAdmin ? null : availableDepartments[0]?.id ?? null));
  useEffect(() => {
    const syncWorkspace = () => setSelectedDepartmentId(readWorkspaceDepartmentId());
    window.addEventListener(WORKSPACE_CONTEXT_EVENT, syncWorkspace);
    window.addEventListener("storage", syncWorkspace);
    return () => {
      window.removeEventListener(WORKSPACE_CONTEXT_EVENT, syncWorkspace);
      window.removeEventListener("storage", syncWorkspace);
    };
  }, []);
  const liveTasks = (tasks.data ?? []).filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  const filteredTasks = selectedDepartmentId ? liveTasks.filter((task) => task.department_id === selectedDepartmentId) : liveTasks;
  const groupedTasks = groupWorkspaceTasks(filteredTasks, []);

  const selectedDepartment = availableDepartments.find((department) => department.id === selectedDepartmentId) ?? null;
  const workspaceLabel = selectedDepartment?.name ?? "All departments";
  const workspace = workspaceForDepartment(selectedDepartment);
  const workspaceKind = workspace?.id as DashboardDepartment | undefined;
  const dashboard = useQuery({ queryKey: departmentDashboardKey(workspaceKind, user?.id), queryFn: () => fetchDepartmentDashboard(workspaceKind!, user?.id), enabled: Boolean(workspaceKind && user?.id) });
  const availability = useQuery({ queryKey: ["workspace-availability", selectedDepartmentId, user?.id], queryFn: () => fetchDepartmentAvailability(selectedDepartmentId!), enabled: Boolean(selectedDepartmentId && user?.id) });
  const personal = personalWorkPulse(liveTasks, user?.email_confirmed_at ? user.email : undefined,
    new Intl.DateTimeFormat("sv-SE").format(new Date()));
  const conciseChecklist = groupedTasks.today.slice(0, 5);
  const quickView = {
    today: groupedTasks.today.length,
    priority: groupedTasks.today.filter((task) => task.priority === "urgent" || task.priority === "high").length,
    pending: groupedTasks.today.length + groupedTasks.later.length,
  };

  return <div className="mx-auto max-w-7xl space-y-6">
    <section className="border-b pb-6">
      <div>
        <p className="text-sm font-medium text-primary">{isAdmin ? "Platform oversight" : "Department workspace"}</p>
        <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="text-2xl font-semibold">{workspaceLabel} tasks</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">{selectedDepartment && workspace ? workspace.summary : isAdmin ? "Select a department to focus its approved work, or keep every department visible for a complete task picture." : "Complete the tasks needing attention today, then review the department’s later work."}</p></div><DepartmentSelector departments={availableDepartments} isAdmin={isAdmin} value={selectedDepartmentId} onChange={(departmentId) => { setSelectedDepartmentId(departmentId); setWorkspaceDepartmentId(departmentId); }} /></div>
      </div>
    </section>

    {user && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold">My daily work</h2>
        <p className="text-sm text-muted-foreground">Your assigned tasks across visible departments.</p></div>
      {!user.email_confirmed_at ? <p className="text-sm">A confirmed account email is required to identify your tasks.</p> :
        tasks.isError ? <p role="alert">Personal tasks could not be loaded.</p> : tasks.isPending ? <p role="status">Loading your tasks…</p> : <>
        <div className="grid gap-3 sm:grid-cols-3">
          {[["Due today",personal.dueToday],["Overdue",personal.overdue],["Blocked",personal.blocked]].map(([label,count]) =>
            <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="text-2xl font-semibold">{count}</p></CardContent></Card>)}
        </div>
        <TaskChecklist title="My priorities" description="Your overdue, due-today, blocked and high-priority work." tasks={personal.today} />
        {personal.assigned[0]?.assignee_id && <Button asChild variant="outline"><Link to="/tasks" search={{assignee:personal.assigned[0].assignee_id,task:undefined}}>Open my tasks</Link></Button>}
      </>}
    </section>}
      {user?.id && <div className="grid gap-3 lg:grid-cols-2"><MyRecentExpenses actorId={user.id} /><ExpenseReviewQueue actorId={user.id} compact /></div>}
    {user?.id && <PersonalOnboarding key={user.id} actor={user.id} />}
    {selectedDepartment && workspace && <>
      <section className="border-y py-5"><div className="mb-3 flex items-center justify-between gap-4"><div><h2 className="text-lg font-semibold">{workspace.label} work</h2><p className="mt-1 text-sm text-muted-foreground">Only the areas relevant to this workspace are shown here. Access remains enforced separately.</p></div><Button asChild variant="outline" size="sm"><Link to="/dashboards" search={{ department: workspace.id }}>Open lead workspace</Link></Button></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{workspace.items.map((item) => <Button key={item.to + item.label} asChild variant="outline" className="h-auto justify-start gap-3 px-3 py-3 text-left"><Link to={item.to}><item.icon className="size-4 shrink-0 text-primary" /><span className="min-w-0"><span className="block text-sm font-medium">{item.label}</span></span></Link></Button>)}</div></section>
      {workspaceKind === "finance" && user?.id && <><FinanceSchedule actor={user.id} /><ExpenseYearDashboard actorId={user.id} /></>}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{workspaceKind === "hr" && user?.id && <InterviewQueueCard actorId={user.id} />}{workspaceKind === "operations" && user?.id && <IncomingReviewCard actorId={user.id} />}{dashboard.data?.metrics.map((metric) => <Card key={metric.label} className={metric.tone === "critical" ? "border-destructive/50" : metric.tone === "attention" ? "border-amber-500/50" : undefined}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{metric.label}</p><p className="mt-1 text-3xl font-semibold">{metric.value ?? "Unavailable"}</p><p className="mt-1 text-xs text-muted-foreground">{metric.detail}</p>{metric.purchaseQueue && <PurchaseQueueLink queue={metric.purchaseQueue} />}{metric.complaintQueue && <ComplaintQueueLink queue={metric.complaintQueue} />}</CardContent></Card>)}</section>
      <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]"><Card><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-lg"><AlertTriangle className="size-4 text-primary" /> Concise pending checklist <Badge variant="secondary">{tasks.isSuccess ? quickView.today : "—"}</Badge></CardTitle><CardDescription>Urgent, high-priority, blocked, due-today, or overdue department work.</CardDescription></CardHeader><CardContent className="space-y-3">{!tasks.isSuccess ? (tasks.isError ? <p role="alert" className="text-sm text-muted-foreground">Tasks could not be loaded. <Button variant="link" disabled={tasks.isFetching} onClick={() => void tasks.refetch()}>{tasks.isFetching ? "Retrying…" : "Retry tasks"}</Button></p> : <p role="status" className="text-sm text-muted-foreground">Loading tasks…</p>) : conciseChecklist.length ? conciseChecklist.map((task) => <Link key={task.id} to="/tasks" search={{ assignee: undefined, task: task.id }} className="block border-b pb-3 last:border-0 last:pb-0 hover:text-primary"><p className="text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">{taskAssigneeLabel(task)}{task.due_date ? ` · Due ${task.due_date}` : ""}{task.project?.code ? ` · ${task.project?.code}` : ""}</p></Link>) : <p className="py-3 text-sm text-muted-foreground">No urgent or due department tasks are visible.</p>}<Button asChild variant="outline" className="w-full"><Link to="/tasks" search={{ assignee: undefined, task: undefined }}>Open task board</Link></Button></CardContent></Card><AvailabilityCard availability={availability} /></section>
      <section><div className="mb-3"><h2 className="text-lg font-semibold">Department quick view</h2><p className="mt-1 text-sm text-muted-foreground">Open work and management areas for today.</p></div><div className="grid gap-3 sm:grid-cols-3"><QuickViewCard label="Needs attention" value={tasks.isSuccess ? quickView.today : null} detail="Today, overdue, blocked, or priority tasks" to="/tasks" /><QuickViewCard label="Priority work" value={tasks.isSuccess ? quickView.priority : null} detail="High and urgent tasks" to="/tasks" /><QuickViewCard label="Pending work" value={tasks.isSuccess ? quickView.pending : null} detail="All open tasks visible to this workspace" to="/tasks" /></div></section>
    </>}
    {tasks.isLoading ? <div className="flex min-h-48 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" /> Loading your work pulse…</div> : tasks.isError ? <div className="border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">Tasks could not be loaded. Your access has not been changed; refresh or try again later.</div> : <>
      <div className="max-w-4xl space-y-4">
        <TaskChecklist title={selectedDepartment ? "Today’s priority tasks" : "Today’s priorities across departments"} description="Urgent, high-priority, blocked, due today, or overdue." tasks={groupedTasks.today} />
        <TaskChecklist title={selectedDepartment ? "Pending for later" : "Pending across departments"} description="Open work that does not need attention today." tasks={groupedTasks.later} defaultOpen={false} />
      </div>
    </>}
  </div>;
}

function DepartmentSelector({ departments, isAdmin, value, onChange }: { departments: CanonicalDepartment[]; isAdmin: boolean; value: string | null; onChange: (departmentId: string | null) => void }) {
  const selectedDepartment = departments.find((department) => department.id === value) ?? null;
  const workTarget = selectedDepartment ? departmentWorkTarget(selectedDepartment) : "/tasks";
  const label = isAdmin ? "Workspace view" : "Department";
  return <div className="w-full sm:w-72"><p className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</p><div className="flex gap-2"><Select value={value ?? "all"} onValueChange={(nextValue) => onChange(nextValue === "all" ? null : nextValue)}><SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger><SelectContent>{isAdmin && <SelectItem value="all"><span className="flex items-center gap-2"><Layers3 className="size-3.5" />All departments</span></SelectItem>}{departments.map((department) => <SelectItem key={department.id} value={department.id}>{department.name}{department.aliases.length ? ` · ${department.aliases.join(", ")}` : ""}</SelectItem>)}</SelectContent></Select>{selectedDepartment && <Button asChild size="icon" variant="outline" title={`Open ${selectedDepartment.name} lead workspace`} aria-label={`Open ${selectedDepartment.name} lead workspace`}><Link to={workTarget}><Wrench className="size-4" /></Link></Button>}</div>{isAdmin && <p className="mt-1.5 text-xs text-muted-foreground">Changes your oversight view only; permissions remain administrator-controlled.</p>}</div>;
}

function QuickViewCard({ label, value, detail, to }: { label: string; value: number | null; detail: string; to: "/tasks" }) {
  return <Link to={to} search={{ assignee: undefined, task: undefined }} className="border p-4 transition-colors hover:bg-muted/60"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-3xl font-semibold">{value ?? "—"}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></Link>;
}

function AvailabilityCard({ availability }: { availability: ReturnType<typeof useQuery<Awaited<ReturnType<typeof fetchDepartmentAvailability>>>> }) {
  return <Card>
    <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-lg"><UsersRound className="size-4 text-primary" /> Team availability today</CardTitle><CardDescription>Active members assigned to this department; approved leave is shown as unavailable.</CardDescription></CardHeader>
    <CardContent>
      {availability.isLoading ? <div className="flex min-h-20 items-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" /> Checking availability…</div> : availability.isError ? <p className="text-sm text-muted-foreground">Availability is not visible to your current access.</p> : availability.data?.total ? <><div className="grid grid-cols-3 gap-2 text-center"><div><p className="text-xl font-semibold">{availability.data.total}</p><p className="text-xs text-muted-foreground">Team</p></div><div className="border-x"><p className="text-xl font-semibold text-emerald-700 dark:text-emerald-400">{availability.data.available}</p><p className="text-xs text-muted-foreground">Available</p></div><div><p className="text-xl font-semibold text-amber-700 dark:text-amber-400">{availability.data.onLeave}</p><p className="text-xs text-muted-foreground">On leave</p></div></div><div className="mt-4 space-y-2 border-t pt-3">{availability.data.team.slice(0, 5).map((employee) => <div key={employee.id} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate">{employee.name}{employee.designation ? <span className="text-muted-foreground"> · {employee.designation}</span> : null}</span><Badge variant={employee.availability === "available" ? "secondary" : "outline"} className="shrink-0">{employee.availability === "available" ? "Available" : "On leave"}</Badge></div>)}</div></> : <p className="py-3 text-sm text-muted-foreground">No active department team members are visible.</p>}
    </CardContent>
  </Card>;
}

export function TaskChecklist({ title, description, tasks, defaultOpen = true }: { title: string; description: string; tasks: ProjectTask[]; defaultOpen?: boolean }) {
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const [saving, setSaving] = useState<string | null>(null);
  const completeTask = async (task: ProjectTask, checked: boolean) => {
    if (!checked || saving || task.lifecycle_source_key) return;
    if (task.department === "qa" && !confirm("QA sign-off: confirm this quality task has been verified and can be closed?")) return;
    try {
      setSaving(task.id);
      await updateTask(task.id, { status: "done" });
      await refreshTaskViews(queryClient);
      toast.success("Task marked complete");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the task");
    } finally {
      setSaving(null);
    }
  };

  const total = tasks.length;
  return <Card>
    <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-lg"><AlertTriangle className="size-4 text-primary" /> {title}<Badge variant="secondary">{total}</Badge></CardTitle><CardDescription>{description}</CardDescription></CardHeader>
    <CardContent className="space-y-1">
       {tasks.map((task) => <Collapsible key={task.id} open={openTaskId === task.id} onOpenChange={(isOpen) => setOpenTaskId(isOpen ? task.id : null)}><div className="border-b py-3 last:border-0"><div className="flex items-start gap-3">{task.lifecycle_source_key ? (
         task.project_id ? <Link to="/projects/$projectId" params={{projectId: task.project_id}}
           search={{tab:"lifecycle"}} hash={`task-${task.id}`}
           className="text-xs text-primary underline">Open stage</Link> : <Badge variant="outline">Lifecycle</Badge>
       ) : <Checkbox checked={false} disabled={Boolean(saving)} aria-busy={saving === task.id} aria-label={`Mark ${task.title} complete`} onCheckedChange={(checked) => void completeTask(task, Boolean(checked))} />}<CollapsibleTrigger className="min-w-0 flex-1 text-left"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-sm font-medium">{task.title}</p><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><UserRound className="size-3" />{taskAssigneeLabel(task)}</span><span className="inline-flex items-center gap-1"><CalendarDays className="size-3" />{taskDueLabel(task.due_date)}</span><StatusBadge status={task.status} />{task.department_record && <span>{task.department_record.code ?? task.department_record.name}</span>}{task.project && <span>{task.project.code}</span>}{task.drive_node_id && <span className="inline-flex items-center gap-1"><FileText className="size-3" />Document linked</span>}</div></div><ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform data-[state=open]:rotate-180" /></div></CollapsibleTrigger></div><CollapsibleContent className="pl-7 pt-3"><TaskDetails task={task} /></CollapsibleContent></div></Collapsible>)}
       {total === 0 && <p className="py-5 text-sm text-muted-foreground">No open tasks are visible in this workspace view.</p>}
      {!defaultOpen && total > 0 && <p className="pt-2 text-xs text-muted-foreground">Open any task to see its notes, progress, project, and owner.</p>}
    </CardContent>
  </Card>;
}

function TaskDetails({ task }: { task: ProjectTask }) {
  const navigate = useNavigate({ from: "/command-center" });
  const progress = task.estimated_hours ? Math.min(100, Math.round((Number(task.logged_hours ?? 0) / Number(task.estimated_hours)) * 100)) : null;
  return <div className="space-y-3 border-l pl-4 text-sm"><div className="flex flex-wrap gap-2"><Badge variant={task.priority === "urgent" ? "destructive" : task.priority === "high" ? "default" : "secondary"}>{task.priority}</Badge><Badge variant="outline">{task.status.replaceAll("_", " ")}</Badge></div>{task.description && <p className="whitespace-pre-wrap text-muted-foreground">{task.description}</p>}{progress !== null && <p className="text-muted-foreground">Progress: {progress}% · {task.logged_hours ?? 0} of {task.estimated_hours} hours logged</p>}<div className="flex flex-wrap gap-2">{task.project && <Button asChild size="sm" variant="outline"><Link to="/projects/$projectId" params={{ projectId: task.project.id }} search={{ tab: undefined }}>Project: {task.project.code}</Link></Button>}{task.assignee && <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/tasks", search: { assignee: task.assignee_id ?? undefined, task: undefined } })}>Assignee: {task.assignee.name}</Button>}{task.drive_node_id ? <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/drive", search: { node: task.drive_node_id ?? undefined } })}>Open document</Button> : <span className="inline-flex items-center px-2 text-xs text-muted-foreground">No document linked</span>}<Button size="sm" variant="ghost" onClick={() => void navigate({ to: "/tasks", search: { assignee: undefined, task: task.id } })}>Open task</Button></div></div>;
}

function StatusBadge({ status }: { status: ProjectTask["status"] }) {
  const variant = status === "blocked" ? "destructive" : status === "in_progress" ? "secondary" : "outline";
  return <Badge variant={variant} className="h-5 px-1.5 text-[10px]">{status.replaceAll("_", " ")}</Badge>;
}

