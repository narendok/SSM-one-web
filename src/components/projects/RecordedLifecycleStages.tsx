import { refreshTaskViews } from "@/lib/refresh-task-views";
import { useEffect } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { ProjectStageAssignment } from "./ProjectStageAssignment";
import { PermissionGate } from "@/components/PermissionGate";
import { ProjectStageHandoverDecision } from "./ProjectStageHandoverDecision";
import { ProjectStageReviewDecision } from "./ProjectStageReviewDecision";
import { ProjectStageWorkActions } from "./ProjectStageWorkActions";
import {
  listMyProjectStageReviewIds,
  listProjectStageHandovers,
  readProjectStageWorkAvailability,
} from "@/lib/project-stage-work.functions";
import { useServerFn } from "@tanstack/react-start";
import { ProjectStageDraft } from "./ProjectStageDraft";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";

const label = (status: string) => status.replaceAll("_", " ");

export function RecordedLifecycleStages({
  projectId,
  actorId,
  departmentId,
  readOnly = false,
  heading = "Recorded lifecycle stages",
}: {
  projectId: string;
  actorId: string;
  departmentId?: string | null;
  readOnly?: boolean;
  heading?: string;
}) {
  const client = useQueryClient();
  const readAvailability = useServerFn(readProjectStageWorkAvailability);
  const availability = useQuery({
    queryKey: ["project-stage-work-availability", actorId, projectId],
    queryFn: () => readAvailability({ data: { projectId } }),
    refetchOnMount: "always",
    retry: false,
    enabled: !readOnly,
  });
  const readReviewIds = useServerFn(listMyProjectStageReviewIds);
  const reviews = useQuery({
    queryKey: ["my-project-stage-reviews", actorId, projectId],
    queryFn: () => readReviewIds({ data: { projectId } }),
    retry: false,
    refetchOnMount: "always",
    enabled: !readOnly,
  });
  const readHandovers = useServerFn(listProjectStageHandovers);
  const handovers = useQuery({
    queryKey: ["project-stage-handovers", actorId, projectId],
    queryFn: () => readHandovers({ data: { projectId } }),
    retry: false,
    refetchOnMount: "always",
    enabled: !readOnly,
  });
  const stages = useQuery({
    queryKey: ["recorded-lifecycle-stages", actorId, projectId],
    retry: false,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_process_stage_records")
        .select(
          "id,lifecycle_template_id,lifecycle_template_stage_id,linked_task_id,status,updated_at,completed_at,lifecycle_template_version,predecessor_record_id,owner_employee_id,reviewer_employee_id,stage:company_process_stages(stage_code,title,sort_order,requires_gated_handover,owning_department:departments!company_process_stages_owning_department_id_fkey(name),reviewer_department:departments!company_process_stages_reviewer_department_id_fkey(name)),owner:employees!project_process_stage_records_owner_employee_id_fkey(display_name),reviewer:employees!project_process_stage_records_reviewer_employee_id_fkey(display_name)",
        )
        .eq("project_id", projectId);
      if (error) throw error;
      return (data ?? []).sort(
        (a, b) =>
          (a.stage?.sort_order ?? Infinity) - (b.stage?.sort_order ?? Infinity) ||
          (a.stage?.stage_code ?? a.id).localeCompare(b.stage?.stage_code ?? b.id),
      );
    },
  });
  const refreshStageWork = async () => {
    await Promise.all([stages.refetch(), reviews.refetch(), handovers.refetch(), refreshTaskViews(client)]);
  };
  const hash = useLocation({ select: (location) => location.hash });
  const visibleIds = (stages.data ?? []).map((stage) => stage.id);
  const taskIds = [...new Set((stages.data ?? []).flatMap(stage =>
    stage.linked_task_id ? [stage.linked_task_id] : []))].sort();
  const tasks = useQuery({
    queryKey: ["project_tasks", projectId, "stage-links", actorId, taskIds],
    enabled: stages.isFetchedAfterMount && !stages.isError && taskIds.length > 0,
    refetchOnMount: "always",
    retry: false,
    queryFn: async () => {
      const rows = [];
      for (let i = 0; i < taskIds.length; i += 50) {
        const { data, error } = await supabase.from("project_tasks")
          .select("id,project_id,title,status,due_date,lifecycle_source_key")
          .eq("project_id", projectId)
          .in("id", taskIds.slice(i, i + 50));
        if (error) throw error;
        rows.push(...(data ?? []).filter(row => row.project_id === projectId));
      }
      return rows;
    },
  });
  const visibleTasks = new Map((tasks.isSuccess && tasks.isFetchedAfterMount ? tasks.data : [])
    .map(task => [task.id, task]));
  type Stage = NonNullable<typeof stages.data>[number];
  const linkedTask = (stage: Stage) => {
    const task = stage.linked_task_id ? visibleTasks.get(stage.linked_task_id) : undefined;
    if (!task?.lifecycle_source_key) return task;
    const { lifecycle_template_id: template, lifecycle_template_version: version, lifecycle_template_stage_id: step } = stage;
    return template && version && step && task.lifecycle_source_key === `lifecycle:${template}:${version}:${step}`
      ? task : undefined;
  };
  const byTask = hash.startsWith("task-");
  const targets = (stages.data ?? []).filter(stage => byTask
    ? linkedTask(stage)?.id === hash.slice(5)
    : hash === `stage-${stage.id}`);
  const targetId = stages.isSuccess && stages.isFetchedAfterMount && targets.length === 1
    ? targets[0].id : null;
  useEffect(() => {
    if (targetId) document.getElementById(`stage-${targetId}`)?.scrollIntoView?.({ block: "start" });
  }, [targetId, hash, projectId]);
  const dependencies = useQuery({
    queryKey: ["recorded-lifecycle-dependencies", actorId, projectId, visibleIds],
    enabled: stages.isFetchedAfterMount && !stages.isError && visibleIds.length > 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("project_stage_dependencies")
        .select("project_stage_record_id,predecessor_stage_record_id")
        .in("project_stage_record_id", visibleIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  const visibleStages = new Map((stages.data ?? []).map((stage) => [stage.id, stage]));

  return (
    <Card className="space-y-3 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{heading}</h3>
          {readOnly && <p className="mt-1 text-xs text-muted-foreground">Recorded stages, assignments and dependencies visible to you. Missing records are not inferred.</p>}
        </div>
        {readOnly && (
          <Button asChild variant="outline" size="sm">
            <Link to="/projects/$projectId" params={{ projectId }} search={{ tab: "lifecycle" }}>
              Open lifecycle controls
            </Link>
          </Button>
        )}
      </header>
      {byTask && stages.isSuccess && stages.isFetchedAfterMount && !targetId &&
        (!taskIds.length || (tasks.isSuccess && tasks.isFetchedAfterMount)) && (
          <p role="status">A unique linked stage could not be verified for this task.</p>
        )}
      {stages.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Lifecycle stages could not be loaded.
          <Button variant="outline" size="sm" onClick={() => void stages.refetch()}>
            Retry stages
          </Button>
        </div>
      ) : !stages.isFetchedAfterMount ? (
        <p className="text-sm text-muted-foreground">Loading project stages…</p>
      ) : !stages.data?.length ? (
        <p className="text-sm text-muted-foreground">
          No stage records are visible for this project.
        </p>
      ) : (
        <>
          {tasks.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
              Linked tasks could not be loaded.
              <Button variant="outline" size="sm" onClick={() => void tasks.refetch()}>Retry linked tasks</Button>
            </div>
          )}
          {dependencies.isError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
              Linked stage dependencies could not be loaded.
              <Button variant="outline" size="sm" onClick={() => void dependencies.refetch()}>
                Retry dependencies
              </Button>
            </div>
          )}
          <ol className="divide-y">
            {stages.data.map((record) => {
              const task = linkedTask(record);
              const handover =
                !handovers.isError &&
                handovers.data?.find((row) => row.stage_record_id === record.id);
              const predecessors = new Set([
                ...(record.predecessor_record_id ? [record.predecessor_record_id] : []),
                ...(!dependencies.isError
                  ? (dependencies.data ?? [])
                      .filter((edge) => edge.project_stage_record_id === record.id)
                      .map((edge) => edge.predecessor_stage_record_id)
                  : []),
              ]);
              return (
                <li
                  key={record.id}
                  id={`stage-${record.id}`}
                  aria-current={targetId === record.id ? "location" : undefined}
                  className="scroll-mt-24 space-y-2 py-3 text-sm aria-current:bg-primary/5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-medium">
                      {record.stage
                        ? `${record.stage.stage_code} · ${record.stage.title}`
                        : "Stage definition unavailable"}
                    </h4>
                    <Badge variant="outline">{label(record.status)}</Badge>
                  </div>
                  <dl className="grid gap-1 text-muted-foreground sm:grid-cols-2">
                    <div>
                      <dt className="inline font-medium">Responsible department </dt>
                      <dd className="inline">
                        {record.stage?.owning_department?.name ?? "Not recorded"}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">Review department </dt>
                      <dd className="inline">
                        {record.stage?.reviewer_department?.name ?? "Not recorded"}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">Owner </dt>
                      <dd className="inline">
                        {record.owner?.display_name ??
                          (record.owner_employee_id ? "Name unavailable" : "Unassigned")}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">Reviewer </dt>
                      <dd className="inline">
                        {record.reviewer?.display_name ??
                          (record.reviewer_employee_id ? "Name unavailable" : "Unassigned")}
                      </dd>
                    </div>
                    {record.lifecycle_template_version && (
                      <div>
                        <dt className="inline font-medium">Template revision </dt>
                        <dd className="inline">{record.lifecycle_template_version}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="inline font-medium">Gate </dt>
                      <dd className="inline">
                        {record.stage?.requires_gated_handover ? "Gated handover required" : "No gated handover recorded"}
                      </dd>
                    </div>
                    {record.completed_at && (
                      <div>
                        <dt className="inline font-medium">Completion recorded </dt>
                        <dd className="inline">
                          {new Date(record.completed_at).toLocaleDateString()}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {record.linked_task_id && (
                    <div className="flex flex-wrap items-center gap-2 rounded border px-3 py-2">
                      <span className="font-medium">Linked task</span>
                      {task ? (
                        <>
                          <Link to="/tasks" search={{ assignee: undefined, task: task.id }}
                            className="break-words text-primary underline underline-offset-4">
                            {task.title}
                          </Link>
                          <Badge variant={task.status === "blocked" ? "destructive" : "outline"}>{label(task.status)}</Badge>
                          <span className="text-muted-foreground">{task.due_date ? "Due " + task.due_date : "No due date"}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">
                          {tasks.isFetching ? "Loading linked task…" : "Linked task unavailable"}
                        </span>
                      )}
                    </div>
                  )}
                  {predecessors.size > 0 && (
                    <ul
                      className="list-disc space-y-1 pl-5 text-muted-foreground"
                      aria-label="Predecessor stages"
                    >
                      {[...predecessors].map((id) => {
                        const prior = visibleStages.get(id);
                        return (
                          <li key={id}>
                            {prior?.stage
                              ? `${prior.stage.stage_code} · ${prior.stage.title} · ${label(prior.status)}`
                              : "Linked predecessor details unavailable"}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {!readOnly && ["NOT_STARTED", "IN_PROGRESS", "BLOCKED", "REDESIGN_REQUIRED"].includes(
                    record.status,
                  ) && (
                    <PermissionGate permission="projects.manage">
                      <ProjectStageAssignment
                        key={record.updated_at}
                        projectId={projectId}
                        actorId={actorId}
                        recordId={record.id}
                        updatedAt={record.updated_at}
                        ownerId={record.owner_employee_id}
                        reviewerId={record.reviewer_employee_id}
                        onSaved={refreshStageWork}
                      />
                    </PermissionGate>
                  )}
                  {!readOnly && handover && (
                    <ProjectStageHandoverDecision
                      projectId={projectId}
                      recordId={record.id}
                      evidenceVersion={handover.evidence_version}
                      evidenceName={handover.evidence_name}
                      requestNote={handover.request_note}
                      mayAccept={handover.may_accept}
                      onSaved={refreshStageWork}
                    />
                  )}
                  {!readOnly && !handover &&
                    record.status === "IN_REVIEW" &&
                    reviews.isFetchedAfterMount &&
                    !reviews.isError &&
                    reviews.data?.includes(record.id) && (
                      <ProjectStageReviewDecision
                        key={record.updated_at}
                        actorId={actorId}
                        projectId={projectId}
                        recordId={record.id}
                        updatedAt={record.updated_at}
                        gated={record.stage?.requires_gated_handover !== false}
                        onSaved={refreshStageWork}
                      />
                    )}
                  {!readOnly && availability.isFetchedAfterMount &&
                    !availability.isError &&
                    availability.data && (
                      <ProjectStageWorkActions
                        key={record.updated_at}
                        projectId={projectId}
                        recordId={record.id}
                        status={record.status}
                        updatedAt={record.updated_at}
                        hasReviewer={Boolean(record.reviewer_employee_id)}
                        readyToStart={
                          dependencies.isSuccess &&
                          [...predecessors].every((id) =>
                            ["HANDED_OVER", "COMPLETE"].includes(
                              visibleStages.get(id)?.status ?? "",
                            ),
                          )
                        }
                        onSaved={refreshStageWork}
                      />
                    )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Card>
  );
}
