import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, ClipboardCheck, ExternalLink, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { departmentTaskFocus, tasksForDepartment, type DashboardDepartment } from "@/lib/department-dashboard";
import { OPEN_TASK_STATUSES, fetchTasks } from "@/lib/tasks";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";

const sb = supabase as any;

type QueueItem = {
  id: string;
  label: string;
  detail: string;
  status: string;
  to: string;
  requestId?: string;
  projectId?: string;
};

function useDepartmentQueues(department: DashboardDepartment) {
  const { user } = useAuth();
  const tasks = useQuery({
    queryKey: ["project_tasks", "department_workspace_tasks", department, user?.id],
    queryFn: () => fetchTasks(),
    enabled: Boolean(user?.id),
  });
  const purchaseRequests = useQuery({
    queryKey: ["department_workspace_purchase_requests", department, user?.id],
    queryFn: async () => {
      const { data, error } = await sb
        .from("purchase_requests")
        .select("id,request_number,status,urgency,required_date,updated_at")
        .in("status", ["SUBMITTED", "UNDER_REVIEW", "PENDING_APPROVAL"])
        .order("updated_at", { ascending: false })
        .limit(6);
      if (error) throw error;
      return data ?? [];
    },
    enabled: Boolean(user?.id) && department === "procurement",
  });
  const gates = useQuery({
    queryKey: ["department_workspace_gates", department, user?.id],
    queryFn: async () => {
      const { data, error } = await sb
        .from("project_stage_gates")
        .select("id,gate_code,title,status,target_date,project_id")
        .not("status", "in", "(COMPLETED,CLOSED,APPROVED)")
        .order("target_date", { ascending: true, nullsFirst: false })
        .limit(6);
      if (error) throw error;
      return data ?? [];
    },
    enabled: Boolean(user?.id) && (department === "rnd" || department === "production" || department === "operations"),
  });

  const departmentTasks = useMemo(() => {
    return tasksForDepartment(tasks.data ?? [], department).filter((task) => OPEN_TASK_STATUSES.includes(task.status));
  }, [department, tasks.data]);

  const approvals = useMemo<QueueItem[]>(() => [
    ...(purchaseRequests.data ?? []).map((request: any) => ({
      id: `purchase-${request.id}`,
      label: request.request_number,
      detail: request.required_date ? `Required ${request.required_date}` : "Purchase review required",
      status: request.status,
      to: "/procurement/requests",
      requestId: request.id,
    })),
    ...(gates.data ?? []).map((gate: any) => ({
      id: `gate-${gate.id}`,
      label: `${gate.gate_code} · ${gate.title}`,
      detail: gate.target_date ? `Target ${gate.target_date}` : "Development-gate review required",
      status: gate.status,
      to: "/projects/$projectId",
      projectId: gate.project_id,
    })),
  ], [gates.data, purchaseRequests.data]);

  return {
    taskQuery: tasks,
    approvalQuery: department === "procurement" ? purchaseRequests : gates,
    todayPriorities: departmentTaskFocus(departmentTasks, "today"),
    overdueTasks: departmentTaskFocus(departmentTasks, "overdue"),
    leadQueues: [
      { name: "Awaiting review", rows: departmentTaskFocus(departmentTasks.filter(t => t.status === "in_review"), "pending") },
      { name: "Unassigned", rows: departmentTaskFocus(departmentTasks.filter(t => !t.assignee_id), "pending") },
      { name: "Blocked", rows: departmentTaskFocus(departmentTasks.filter(t => t.status === "blocked"), "pending") },
    ],
    approvals,
  };
}

export function DepartmentWorkspaceQueues({ department }: { department: DashboardDepartment }) {
  const { taskQuery, approvalQuery, todayPriorities, overdueTasks, leadQueues, approvals } = useDepartmentQueues(department);

  return (
    <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CalendarClock className="size-5 text-primary" /> Today’s lead priorities</CardTitle>
          <CardDescription>Urgent, high-priority, blocked, and due-today work visible to this department.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {taskQuery.isError && <QueueError cached={Boolean(taskQuery.data)} retry={() => void taskQuery.refetch()} />}
          {taskQuery.isLoading ? <Loading /> : taskQuery.isError && !taskQuery.data ? null : todayPriorities.length === 0 ? <Empty label="No urgent, blocked, high-priority, or due-today tasks are visible." /> : todayPriorities.slice(0, 5).map((task) => (
            <Link key={task.id} to="/tasks" search={{ assignee: undefined, task: task.id }} className="flex flex-col gap-2 border-b pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between hover:text-primary">
              <div className="min-w-0"><p className="truncate text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">{task.assigneeName ?? "Unassigned"}{task.projectCode ? ` · ${task.projectCode}` : ""}{task.dueDate ? ` · Due ${task.dueDate}` : " · No due date"}</p></div>
              <div className="flex shrink-0 flex-wrap gap-1"><PriorityBadge priority={task.priority} />{task.status === "blocked" && <Badge variant="destructive">Blocked</Badge>}</div>
            </Link>
          ))}
          <Button asChild variant="outline" className="w-full"><Link to="/tasks" search={{ assignee: undefined, task: undefined }}>Open all tasks <ExternalLink className="size-4" /></Link></Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><AlertTriangle className="size-5 text-destructive" /> Past due</CardTitle>
          <CardDescription>Open department work that needs recovery.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {taskQuery.isLoading ? <Loading /> : taskQuery.isError && !taskQuery.data ? <p className="text-sm text-muted-foreground">Past-due tasks are unavailable.</p> : overdueTasks.length === 0 ? <Empty label="No past-due tasks are visible." /> : overdueTasks.slice(0, 4).map((task) => (
            <Link key={task.id} to="/tasks" search={{ assignee: undefined, task: task.id }} className="block border-b pb-3 last:border-0 last:pb-0 hover:text-primary"><p className="text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">Due {task.dueDate} · {task.assigneeName ?? "Unassigned"}</p></Link>
          ))}
          <Button asChild variant="outline" className="w-full"><Link to="/tasks" search={{ assignee: undefined, task: undefined }}>Review pending tasks <ExternalLink className="size-4" /></Link></Button>
        </CardContent>
      </Card>

      {taskQuery.isSuccess && (
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Department follow-up</CardTitle>
            <CardDescription>Open tasks can appear in more than one list. Select a task to review its details.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            {leadQueues.map(({ name, rows }) => (
              <section key={name} aria-label={name} className="min-w-0">
                <h3 className="flex items-center gap-2 text-sm font-medium">{name} <Badge variant="outline">{rows.length}</Badge></h3>
                <div className="mt-2 max-h-64 overflow-y-auto">
                  {rows.map(task => (
                    <Link key={task.id} to="/tasks" search={{ assignee: undefined, task: task.id }}
                      className="block border-t py-2 text-sm hover:text-primary">
                      <p className="break-words font-medium">{task.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {task.assigneeName ?? "Unassigned"} · {task.dueDate ? "Due " + task.dueDate : "No due date"}
                      </p>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </CardContent>
        </Card>
      )}

      {approvalQuery.isEnabled && <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ClipboardCheck className="size-5 text-primary" /> Review and gate work</CardTitle>
          <CardDescription>Open the relevant request or project delivery tab to review its recorded state.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {approvalQuery.isError && <QueueError cached={Boolean(approvalQuery.data)} retry={() => void approvalQuery.refetch()} />}
          {approvalQuery.isLoading ? <Loading /> : approvalQuery.isError && !approvalQuery.data ? null : approvals.length === 0 ? <Empty label="No pending requests or open gates are visible to you." /> : approvals.slice(0, 4).map((item) => (
            <Link key={item.id} to={item.to} params={item.projectId ? { projectId: item.projectId } : undefined} search={item.requestId ? { request: item.requestId } : item.projectId ? { tab: "delivery" } : undefined} className="block border-b pb-3 last:border-0 last:pb-0 hover:text-primary">
              <p className="text-sm font-medium">{item.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.detail} · {item.status.replaceAll("_", " ")}</p>
            </Link>
          ))}
          <Button asChild variant="outline" className="w-full"><Link to={department === "procurement" ? "/procurement/requests" : "/projects"}>Open approval work <ExternalLink className="size-4" /></Link></Button>
        </CardContent>
      </Card>}

    </div>
  );
}

function QueueError({ cached, retry }: { cached: boolean; retry: () => void }) {
  return <p role="alert" className="text-sm text-muted-foreground">
    {cached ? "Queue refresh failed. Showing the last loaded data." : "This queue could not be loaded."}
    <Button type="button" variant="link" onClick={retry}>Retry</Button>
  </p>;
}

function Loading() {
  return <div className="flex min-h-24 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" /> Loading queue…</div>;
}

function Empty({ label }: { label: string }) {
  return <p className="min-h-24 text-sm text-muted-foreground">{label}</p>;
}

function PriorityBadge({ priority }: { priority: "low" | "medium" | "high" | "urgent" }) {
  const label = priority === "urgent" ? "Urgent" : priority === "high" ? "High" : priority === "medium" ? "Medium" : "Low";
  const variant = priority === "urgent" ? "destructive" : priority === "high" ? "secondary" : "outline";
  return <Badge variant={variant}>{label}</Badge>;
}