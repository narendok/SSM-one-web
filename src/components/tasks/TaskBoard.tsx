import { useAuth } from "@/hooks/useAuth";
import { refreshTaskViews } from "@/lib/refresh-task-views";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, ChevronDown, FileText, LayoutGrid, List, Plus, SlidersHorizontal, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  DEPARTMENTS, TASK_PRIORITIES, TASK_STATUSES, department as findDepartment,
  fetchTasks, statusLabel, taskAssigneeLabel, updateTask, type ProjectTask, type TaskStatus,
} from "@/lib/tasks";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { TaskDialog } from "./TaskDialog";
import { TaskDrawer } from "./TaskDrawer";

const localDay = () => new Intl.DateTimeFormat("sv-SE").format(new Date());

function useTaskDay() {
  const [today, setToday] = useState(localDay);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      setToday(localDay());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, Math.max(1000, midnight.getTime() - Date.now()));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return today;
}

type TaskBoardProps = { signedInEmail?: string; readOnly?: boolean; departmentId?: string; initialView?: "board" | "table"; projectId?: string; compact?: boolean; assigneeId?: string; taskId?: string; onTaskChange?: (taskId: string | undefined) => void };

export function TaskBoard(props: TaskBoardProps) {
  const { user, loading } = useAuth();
  if (!user) return loading ? <p role="status">Loading task workspace…</p> : null;
  return <ScopedTaskBoard key={JSON.stringify([user.id, props.projectId, props.departmentId, props.readOnly])}
    {...props} actorId={user.id} />;
}

function ScopedTaskBoard({
  actorId, projectId, compact = false, assigneeId, taskId, onTaskChange, departmentId,
  signedInEmail, readOnly = false, initialView = "table",
}: TaskBoardProps & { actorId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const routeSearch = useRouterState({ select: (state) => state.location.search }) as { assignee?: string; task?: string };
  const activeAssigneeId = assigneeId ?? (projectId ? undefined : routeSearch.assignee);
  const activeTaskId = taskId ?? (projectId ? undefined : routeSearch.task);
  const [view, setView] = useState<"board" | "table">(initialView);
  const [deps, setDeps] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [dailyFocus, setDailyFocus] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectTask | null>(null);
  const [openId, setOpenId] = useState<string | null>(activeTaskId ?? null);
  const [dragId, setDragId] = useState<string | null>(null);

  const { data, error, isError, isLoading, refetch } = useQuery({
    queryKey: ["project_tasks", projectId ?? "all", departmentId ?? "all-departments", actorId],
    queryFn: () => departmentId ? fetchTasks(projectId, departmentId) : fetchTasks(projectId),
  });
  // Presentation scope only; backend RLS remains authoritative.
  const tasks = useMemo(() => (data ?? []).filter(task => !departmentId || task.department_id === departmentId), [data, departmentId]);
  const accountEmail = signedInEmail?.trim().toLowerCase();
  const scopedTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter(t =>
      (!deps.size || deps.has(t.department)) &&
      (!activeAssigneeId || t.assignee_id === activeAssigneeId) &&
      (!q || [t.title, t.assignee?.name, t.project?.code].some(value => value?.toLowerCase().includes(q)))
    );
  }, [tasks, deps, search, activeAssigneeId]);
  const myOpenTasks = accountEmail
    ? scopedTasks.filter((task) =>
        task.assignee_id &&
        task.assignee?.id === task.assignee_id &&
        task.assignee.email?.trim().toLowerCase() === accountEmail &&
        task.status !== "done"
      )
    : [];
  const today = useTaskDay();
  const dailyGroups = useMemo(() => [
    { label: "Open", tasks: myOpenTasks },
    { label: "Due today", tasks: myOpenTasks.filter((task) => task.due_date === today) },
    { label: "Overdue", tasks: myOpenTasks.filter((task) => task.due_date && task.due_date < today) },
    { label: "Blocked", tasks: myOpenTasks.filter((task) => task.status === "blocked") },
    { label: "In review", tasks: myOpenTasks.filter(task => task.status === "in_review") },
    { label: "No due date", tasks: myOpenTasks.filter(task => !task.due_date) },
  ], [myOpenTasks, today]);
  const queues = [
    { label: "Unassigned", tasks: scopedTasks.filter(task => !task.assignee_id && task.status !== "done") },
    { label: "Awaiting review", tasks: scopedTasks.filter(task => task.status === "in_review") },
  ];
  const focusedTasks = [...dailyGroups, ...queues].find((group) => group.label === dailyFocus)?.tasks;
  const hasTaskData = data !== undefined;
  const initialReadFailed = isError && !hasTaskData;
  const readError = error instanceof Error ? error.message : "Read unavailable";

  const filtered = focusedTasks ?? scopedTasks;

  const grouped = useMemo(() => {
    const m: Record<string, ProjectTask[]> = {};
    for (const s of TASK_STATUSES) m[s.value] = [];
    for (const t of filtered) m[t.status]?.push(t);
    return m;
  }, [filtered]);

  const projectTaskSummary = useMemo(() => {
    const statusCounts = TASK_STATUSES.map((status) => ({
      ...status,
      count: tasks.filter((task) => task.status === status.value).length,
    }));
    const datedTasks = tasks
      .filter((task) => task.status !== "done" && task.due_date)
      .sort((left, right) => (left.due_date ?? "").localeCompare(right.due_date ?? ""));

    return {
      statusCounts,
      unassignedCount: tasks.filter((task) => !task.assignee_id && task.status !== "done").length,
      datedTasks: datedTasks.slice(0, 3),
    };
  }, [tasks]);

  function refresh() {
    void refreshTaskViews(qc);
  }

  async function move(task: ProjectTask, status: TaskStatus) {
    if (readOnly || task.lifecycle_source_key || task.status === status) return;
    if (status === "done" && task.department === "qa") {
      if (!confirm("QA sign-off: confirm this quality task has been verified and can be closed?")) return;
    }
    try {
      await updateTask(task.id, { status });
      toast.success(`${task.title} → ${statusLabel(status)}`);
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not move the task");
    }
  }

  function toggleDep(value: string) {
    setDeps((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  const openTask = tasks.find((t) => t.id === (activeTaskId ?? openId)) ?? null;

  function setSelectedTask(nextTaskId: string | undefined) {
    setOpenId(nextTaskId ?? null);
    if (onTaskChange) {
      onTaskChange(nextTaskId);
      return;
    }
    if (projectId) return;
    void navigate({ to: "/tasks", search: { assignee: activeAssigneeId, task: nextTaskId } });
  }

  return (
    <div className="space-y-4">
      {activeTaskId && hasTaskData && !isError && !openTask && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
          The linked task is unavailable in this view.
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Retry task</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedTask(undefined)}>Dismiss</Button>
        </div>
      )}
      {accountEmail && hasTaskData && (
        <Card className="space-y-2 p-4">
          <h2 className="text-sm font-semibold">My daily task summary</h2>
          {myOpenTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open tasks match your account and current filters.</p>
          ) : (
            <dl className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {dailyGroups.map(({ label, tasks: groupTasks }) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd>
                    <Button size="sm" variant={dailyFocus === label ? "secondary" : "ghost"}
                      aria-label={`Show my ${label.toLowerCase()} tasks`}
                      aria-pressed={dailyFocus === label}
                      className="text-lg font-semibold tabular-nums"
                      onClick={() => setDailyFocus((current) => current === label ? null : label)}>
                      {groupTasks.length}
                    </Button>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {hasTaskData && !activeAssigneeId && queues.map(queue => (
          <Button key={queue.label} size="sm" variant={dailyFocus === queue.label ? "secondary" : "outline"}
            aria-pressed={dailyFocus === queue.label}
            onClick={() => setDailyFocus(current => current === queue.label ? null : queue.label)}>
            {queue.label} · {queue.tasks.length}
          </Button>
        ))}
        {dailyFocus && <Button variant="outline" size="sm" onClick={() => setDailyFocus(null)}>Clear daily task filter</Button>}
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tasks, people, projects…"
          className="h-9 w-full sm:max-w-xs"
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" ><SlidersHorizontal className="size-4" /> Departments{deps.size ? ` (${deps.size})` : ""}<ChevronDown className="size-3.5" /></Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-60 p-2">
            <div className="space-y-1">
              {DEPARTMENTS.map((department) => <label key={department.value} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted"><Checkbox checked={deps.has(department.value)} onCheckedChange={() => toggleDep(department.value)} /><span className={cn("size-2 rounded-full", department.dot)} /><span className="flex-1">{department.label}</span>{hasTaskData && <span className="text-xs text-muted-foreground">{tasks.filter((task) => task.department === department.value).length}</span>}</label>)}
            </div>
            {deps.size > 0 && <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setDeps(new Set())}>Clear filters</Button>}
          </PopoverContent>
        </Popover>
        <div className="flex items-center gap-1 rounded-md border p-0.5">
          <Button variant={view === "board" ? "secondary" : "ghost"} size="sm" onClick={() => setView("board")}>
            <LayoutGrid className="h-4 w-4" /> Board
          </Button>
          <Button variant={view === "table" ? "secondary" : "ghost"} size="sm" onClick={() => setView("table")}>
            <List className="h-4 w-4" /> Table
          </Button>
        </div>
        {hasTaskData && <span className="text-xs text-muted-foreground">{filtered.length} task{filtered.length === 1 ? "" : "s"}{activeAssigneeId ? " for selected assignee" : ""}{isError ? " · refresh failed" : ""}</span>}
        {activeAssigneeId && !assigneeId && !projectId && <Button variant="ghost" size="sm" onClick={() => void navigate({ to: "/tasks", search: { assignee: undefined, task: activeTaskId } })}>Clear assignee</Button>}
        {!readOnly && <Button className="ml-auto" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New task</Button>}
        {readOnly && <Badge variant="outline">Read-only task view</Badge>}
      </div>

      {projectId && (
        <ProjectTaskSummary
          isLoading={isLoading}
          initialReadFailed={initialReadFailed}
          readError={readError}
          tasks={tasks}
          summary={projectTaskSummary}
          onRetry={() => void refetch()}
        />
      )}

      {isLoading && <p className="text-sm text-muted-foreground">Loading tasks…</p>}
      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>{hasTaskData ? `These records could not be refreshed. ${readError}` : `These records could not be loaded. ${readError}`}</span>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      {!isLoading && !initialReadFailed && view === "board" && (
        <div className={cn("grid gap-3", compact ? "md:grid-cols-3 xl:grid-cols-5" : "md:grid-cols-3 xl:grid-cols-5")}>
          {TASK_STATUSES.map((col) => (
            <div
              key={col.value}
              onDragOver={(e) => { if (!readOnly) e.preventDefault(); }}
              onDrop={() => {
                const t = tasks.find((x) => x.id === dragId);
                setDragId(null);
                if (!readOnly && t) move(t, col.value);
              }}
              className="rounded-lg border bg-muted/30 p-2 min-h-[140px] space-y-2"
            >
              <div className="flex items-center gap-2 px-1 text-sm font-medium">
                <span className={cn("h-2 w-2 rounded-full", col.color)} />
                {col.label}
                <span className="ml-auto text-xs text-muted-foreground">{grouped[col.value].length}</span>
              </div>
              {grouped[col.value].map((t) => {
                const dep = findDepartment(t.department);
                return (
                  <Card
                    key={t.id}
                    draggable={!readOnly && !t.lifecycle_source_key}
                    onDragStart={() => { if (!readOnly && !t.lifecycle_source_key) setDragId(t.id); }}
                    onClick={() => setSelectedTask(t.id)}
                    className="cursor-pointer p-2.5 space-y-1.5 hover:border-primary/50"
                  >
                    <div className="text-sm font-medium leading-snug">{t.title}</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {dep && <Badge variant="outline" className={cn("text-[10px] py-0", dep.pill)}>{dep.label}</Badge>}
                      {t.project && (
                        <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">{t.project.code}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1"><User className="h-3 w-3" />{taskAssigneeLabel(t)}</span>
                      {t.due_date && <span className="flex items-center gap-1"><CalendarDays className="h-3 w-3" />{t.due_date}</span>}
                      <span className={cn("ml-auto", TASK_PRIORITIES.find((p) => p.value === t.priority)?.color)}>
                        {TASK_PRIORITIES.find((p) => p.value === t.priority)?.label}
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {!isLoading && !initialReadFailed && view === "table" && (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Assignee</TableHead>
                <TableHead>Document</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((t) => {
                const dep = findDepartment(t.department);
                return (
                    <TableRow key={t.id} className="cursor-pointer" onClick={() => setSelectedTask(t.id)}>
                    <TableCell className="font-medium">{t.title}</TableCell>
                    <TableCell>{dep && <Badge variant="outline" className={dep.pill}>{dep.label}</Badge>}</TableCell>
                    <TableCell className="font-mono text-xs">{t.project?.code ?? "—"}</TableCell>
                    <TableCell>{taskAssigneeLabel(t)}</TableCell>
                    <TableCell>{t.drive_node_id ? <span className="inline-flex items-center gap-1 text-muted-foreground"><FileText className="size-3.5" /> Linked</span> : "—"}</TableCell>
                    <TableCell className={TASK_PRIORITIES.find((p) => p.value === t.priority)?.color}>
                      {TASK_PRIORITIES.find((p) => p.value === t.priority)?.label}
                    </TableCell>
                    <TableCell>{t.due_date ?? "—"}</TableCell>
                    <TableCell>{statusLabel(t.status)}</TableCell>
                  </TableRow>
                );
              })}
              {filtered.length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">No tasks match.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {!readOnly && <>
      <TaskDialog actorId={actorId} open={creating} onOpenChange={setCreating} projectId={projectId} defaultDepartmentId={departmentId} />
      <TaskDialog
        actorId={actorId}
        open={!!editing}
        onOpenChange={(v) => { if (!v) setEditing(null); }}
        task={editing}
        defaultDepartmentId={departmentId}
        projectId={projectId}
      />
      <TaskDrawer
        key={openTask?.id}
        actorId={actorId}
        task={openTask}
        onOpenChange={(v) => { if (!v) setSelectedTask(undefined); }}
        onEdit={(t) => { setSelectedTask(undefined); setEditing(t); }}
      />
      </>}
      {readOnly && <Dialog open={!!openTask} onOpenChange={(open) => { if (!open) setSelectedTask(undefined); }}>
        <DialogContent><DialogHeader><DialogTitle>{openTask?.title ?? "Task"}</DialogTitle><DialogDescription>Read-only internal task details</DialogDescription></DialogHeader>
          {openTask && <div className="space-y-3 text-sm"><p className="whitespace-pre-wrap">{openTask.description || "No description recorded."}</p><p>{statusLabel(openTask.status)} · {openTask.priority}</p><p>{taskAssigneeLabel(openTask)} · {openTask.due_date ?? "No due date"}</p></div>}
        </DialogContent>
      </Dialog>}
    </div>
  );
}

function ProjectTaskSummary({
  isLoading,
  initialReadFailed,
  readError,
  tasks,
  summary,
  onRetry,
}: {
  isLoading: boolean;
  initialReadFailed: boolean;
  readError: string;
  tasks: ProjectTask[];
  summary: {
    statusCounts: Array<(typeof TASK_STATUSES)[number] & { count: number }>;
    unassignedCount: number;
    datedTasks: ProjectTask[];
  };
  onRetry: () => void;
}) {
  if (isLoading) {
    return <Card className="p-4 text-sm text-muted-foreground">Loading visible project tasks…</Card>;
  }

  if (initialReadFailed) {
    return (
      <Card className="p-4">
        <p className="text-sm font-medium">Project task summary unavailable</p>
        <p className="mt-1 text-sm text-muted-foreground">Visible project tasks could not be loaded. {readError}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Retry</Button>
      </Card>
    );
  }

  if (!tasks.length) {
    return (
      <Card className="p-4">
        <p className="text-sm font-medium">Visible project tasks</p>
        <p className="mt-1 text-sm text-muted-foreground">No project tasks are currently visible to you.</p>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Visible project tasks</p>
          <p className="mt-1 text-sm text-muted-foreground">{tasks.length} task{tasks.length === 1 ? "" : "s"} currently visible to you.</p>
        </div>
        <span className="text-sm text-muted-foreground">{summary.unassignedCount} unassigned</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {summary.statusCounts.map((status) => (
          <Badge key={status.value} variant="outline">{status.label}: {status.count}</Badge>
        ))}
      </div>
      <div className="mt-4 space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Earliest open due dates</p>
        {summary.datedTasks.length ? (
          summary.datedTasks.map((task) => (
            <div key={task.id} className="grid gap-1 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:gap-3">
              <span className="min-w-0 truncate font-medium">{task.title}</span>
              <span className="text-muted-foreground">{taskAssigneeLabel(task)}</span>
              <span className="text-muted-foreground">Due {task.due_date}</span>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">No due dates are recorded for visible open tasks.</p>
        )}
      </div>
    </Card>
  );
}
