import { PermissionGate } from "@/components/PermissionGate";
import { ProjectMaterials } from "@/components/projects/ProjectMaterials";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  GitPullRequest,
  Layers,
  Pencil,
  Settings2,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DriveBrowser } from "@/components/drive/DriveBrowser";
import { FirmwareVault } from "@/components/drive/FirmwareVault";
import { CadVault } from "@/components/drive/CadVault";
import { ProjectBomsTab } from "@/components/projects/ProjectBomsTab";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { ProjectAnalysisSummary } from "@/components/projects/ProjectAnalysisSummary";
import { ProjectTeamTab } from "@/components/projects/ProjectTeamTab";
import { ProjectOperationalTab, ProjectRequirementContext } from "@/components/projects/ProjectOperationalTabs";
import { SharedProductLifecycle } from "@/components/projects/SharedProductLifecycle";
import { ProjectBomReview } from "@/components/projects/ProjectBomReview";
import { ProjectStructuredDocuments } from "@/components/projects/ProjectStructuredDocuments";
import { getSampleProjectById, type Project } from "@/lib/projects";
import { ProjectDialog } from "@/components/projects/ProjectDialog";
import { useAuth } from "@/hooks/useAuth";
import { fetchTasks, OPEN_TASK_STATUSES } from "@/lib/tasks";
import { Progress } from "@/components/ui/progress";

const sb = supabase as any;

export const Route = createFileRoute("/_authenticated/projects/$projectId")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Project workspace — PartsBench" },
      {
        name: "description",
        content: "Files, firmware builds, CAD models and tasks for this hardware project.",
      },
      { property: "og:title", content: "Project workspace — PartsBench" },
      {
        property: "og:description",
        content: "Files, firmware builds, CAD models and tasks for this hardware project.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProjectDetailPage,
});

function ProjectDetailPage() {
  const { projectId } = Route.useParams();
  const { tab } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { role, user } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState(tab === "analysis" ? "overview" : (tab ?? "overview"));

  const openProjectTab = (value: string) => {
    setActiveTab(value);
    void navigate({ search: { tab: value }, replace: true });
  };

  const { data: project, isLoading } = useQuery({
    queryKey: ["project", projectId],
    queryFn: async () => {
      try {
        const { data, error } = await sb
          .from("projects")
          .select("*")
          .eq("id", projectId)
          .maybeSingle();
        if (data) return data as Project;
      } catch (err) {
        console.warn("Project DB lookup failed, checking sample fallback:", err);
      }
      return getSampleProjectById(projectId) ?? null;
    },
  });

  const { data: componentCount = 0 } = useQuery({
    queryKey: ["project_component_count", projectId],
    queryFn: async () => {
      const { count } = await sb
        .from("component_projects")
        .select("component_id", { count: "exact", head: true })
        .eq("project_id", projectId);
      return count ?? 0;
    },
  });

  const {
    data: projectTasks,
    isLoading: areTasksLoading,
    isError: hasTaskError,
  } = useQuery({
    queryKey: ["project_tasks", projectId, "all-departments", user?.id],
    enabled: Boolean(user),
    queryFn: () => fetchTasks(projectId),
  });

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!project)
    return <Card className="p-8 text-center text-muted-foreground">Project not found.</Card>;

  const visibleTasks = projectTasks ?? [];
  const openTaskCount = visibleTasks.filter((task) =>
    OPEN_TASK_STATUSES.includes(task.status),
  ).length;
  const completedTaskCount = visibleTasks.filter((task) => task.status === "done").length;
  const taskProgress = visibleTasks.length
    ? Math.round((completedTaskCount / visibleTasks.length) * 100)
    : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon">
          <Link to="/projects" search={{ tab: undefined }}>
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <span className="h-8 w-2 rounded-sm" style={{ background: project.color }} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{project.code}</span>
            <h1 className="text-2xl font-semibold truncate">{project.name}</h1>
            {project.status === "archived" && <Badge variant="secondary">archived</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {project.revision ? `Revision ${project.revision} · ` : ""}
            {componentCount} tagged component{componentCount === 1 ? "" : "s"}
          </p>
        </div>
        {role === "admin" && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto shrink-0"
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-4" /> Edit project
          </Button>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={openProjectTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview" className="gap-1.5 font-semibold text-primary">
            <Layers className="size-3.5" />
            <span>Overview & Analysis</span>
          </TabsTrigger>
          <TabsTrigger value="lifecycle">Lifecycle</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="inputs">Inputs</TabsTrigger>
          <TabsTrigger value="delivery">Delivery</TabsTrigger>
          <TabsTrigger value="engineering">Engineering</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="bom">BOM</TabsTrigger>
          <TabsTrigger value="bom-review">BOM review</TabsTrigger>
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="firmware">Firmware</TabsTrigger>
          <TabsTrigger value="mechanical">Mechanical</TabsTrigger>
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="pt-4 space-y-5">
          {user && !user.id.startsWith("user-") && !getSampleProjectById(projectId) && (
            <PermissionGate permission="engineering.view">
              <ProjectMaterials actor={user.id} projectId={projectId} />
            </PermissionGate>
          )}
          <ProjectAnalysisSummary project={project} actorId={user?.id} />
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SnapshotCard
              icon={GitPullRequest}
              label="Project stage"
              value={project.project_stage.replaceAll("_", " ")}
              detail={`Health: ${project.health_status}`}
            />
            <SnapshotCard
              icon={ClipboardList}
              label="Open work"
              value={areTasksLoading ? "…" : hasTaskError ? "—" : String(openTaskCount)}
              detail={
                areTasksLoading
                  ? "Checking visible project tasks"
                  : hasTaskError
                    ? "Visible task data is unavailable"
                    : visibleTasks.length
                      ? `${completedTaskCount} of ${visibleTasks.length} visible tasks done`
                      : "No visible project tasks"
              }
            />
            <SnapshotCard
              icon={Settings2}
              label="Tagged components"
              value={String(componentCount)}
              detail="Current project association"
            />
            <SnapshotCard
              icon={CheckCircle2}
              label="Project status"
              value={project.status.replaceAll("_", " ")}
              detail={
                project.target_sop_date
                  ? `Target SOP: ${project.target_sop_date}`
                  : "No target SOP recorded"
              }
            />
          </section>

          <section className="grid gap-3 xl:grid-cols-[1.25fr_0.75fr]">
            <Card className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Visible task completion</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {areTasksLoading
                      ? "Checking the project tasks currently visible to you."
                      : hasTaskError
                        ? "Visible task data is currently unavailable."
                        : visibleTasks.length
                          ? "Based only on the project tasks currently visible to you."
                          : "No project tasks are currently visible to you."}
                  </p>
                </div>
                <span className="text-2xl font-semibold">
                  {areTasksLoading || hasTaskError || !visibleTasks.length ? "—" : `${taskProgress}%`}
                </span>
              </div>
              <Progress
                className="mt-4"
                value={areTasksLoading || hasTaskError || !visibleTasks.length ? 0 : taskProgress}
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <ProjectAreaLink
                  onOpen={openProjectTab}
                  value="delivery"
                  label="Delivery controls"
                  icon={GitPullRequest}
                />
                <ProjectAreaLink
                  onOpen={openProjectTab}
                  value="engineering"
                  label="Engineering records"
                  icon={Settings2}
                />
                <ProjectAreaLink
                  onOpen={openProjectTab}
                  value="bom"
                  label="BOMs"
                  icon={FileSpreadsheet}
                />
                <ProjectAreaLink
                  onOpen={openProjectTab}
                  value="files"
                  label="Files"
                  icon={FolderOpen}
                />
                <ProjectAreaLink
                  onOpen={openProjectTab}
                  value="tasks"
                  label="Tasks"
                  icon={ClipboardList}
                />
              </div>
            </Card>
            <Card className="p-4">
              <p className="text-sm font-medium">Current focus</p>
              <p className="mt-2 text-sm text-muted-foreground">
                {areTasksLoading
                  ? "Checking visible project tasks."
                  : hasTaskError
                    ? "Open-task information is currently unavailable."
                    : openTaskCount
                      ? `${openTaskCount} open task${openTaskCount === 1 ? "" : "s"} needs attention in this project.`
                      : "No open project tasks are visible."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Badge variant="outline">{project.status}</Badge>
                <Badge variant="secondary">{project.health_status}</Badge>
              </div>
            </Card>
          </section>

          <details open className="rounded-lg border bg-card p-4">
            <summary className="cursor-pointer text-sm font-semibold">Project work · common board</summary>
            <p className="mt-2 text-xs text-muted-foreground">
              The same project tasks shown in Tasks. Completion reflects visible work, not stage approval.
            </p>
            <div className="mt-4">
              <TaskBoard projectId={projectId} compact initialView="board" readOnly />
            </div>
          </details>
          <div className="grid gap-3 lg:grid-cols-3">
            <Card className="p-4 space-y-2 text-sm lg:col-span-2">
              <Row label="Code" value={project.code} />
              <Row label="Project type" value={project.project_type.replaceAll("_", " ")} />
              <Row label="Project stage" value={project.project_stage.replaceAll("_", " ")} />
              <Row label="Health" value={project.health_status} />
              <Row label="Priority" value={project.priority} />
              <Row label="Revision" value={project.revision ?? "—"} />
              <Row label="Target SOP" value={project.target_sop_date ?? "—"} />
              <Row label="Tagged components" value={String(componentCount)} />
              <div className="flex gap-2">
                <span className="w-40 text-muted-foreground">Design link</span>
                {project.design_link ? (
                  <a
                    href={project.design_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" /> open
                  </a>
                ) : (
                  <span>—</span>
                )}
              </div>
            </Card>
            <Card className="p-4 space-y-3">
              <div>
                <p className="text-sm font-medium">Delivery record</p>
                <p className="text-sm text-muted-foreground">
                  Use the Delivery and Engineering areas to review gates, issues, changes, and
                  release records.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">{project.status}</Badge>
                <Badge variant="secondary">{project.health_status}</Badge>
              </div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="lifecycle" className="pt-4">
          <SharedProductLifecycle
            project={project}
            actorId={user?.id}
            onOpenDelivery={() => openProjectTab("delivery")}
            onOpenFiles={() => openProjectTab("files")}
            onOpenTasks={() => openProjectTab("tasks")}
          />
        </TabsContent>

        <TabsContent value="team" className="pt-4">
          <ProjectTeamTab projectId={projectId} />
        </TabsContent>
        <TabsContent value="inputs" className="pt-4 space-y-8">
          <ProjectRequirementContext projectId={projectId} baselineId={project.requirement_baseline_id} />
          {project.requirement_baseline_id && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Engineering handover actions">
              <Button type="button" variant="outline" onClick={() => openProjectTab("engineering")}>
                Open Engineering register
              </Button>
              <Button type="button" variant="outline" onClick={() => openProjectTab("bom")}>
                Open project BOMs
              </Button>
            </div>
          )}
          <ProjectOperationalTab projectId={projectId} kind="design" />
          <ProjectOperationalTab projectId={projectId} kind="research" />
        </TabsContent>
        <TabsContent value="delivery" className="pt-4 space-y-8">
          <ProjectOperationalTab projectId={projectId} kind="gates" />
          <ProjectOperationalTab projectId={projectId} kind="issues" />
          <ProjectOperationalTab projectId={projectId} kind="changes" />
        </TabsContent>
        <TabsContent value="engineering" className="pt-4">
          <ProjectOperationalTab projectId={projectId} kind="registers" onOpenFiles={() => openProjectTab("files")} />
        </TabsContent>

        <TabsContent value="documents" className="pt-4">
          <ProjectStructuredDocuments
            projectId={projectId}
            projectDepartmentId={project.department_id}
            onOpenFolder={() => openProjectTab("files")}
          />
        </TabsContent>

        <TabsContent value="bom" className="pt-4">
          <ProjectBomsTab projectId={projectId} />
        </TabsContent>

        <TabsContent value="bom-review" className="pt-4">
          <ProjectBomReview key={projectId} project={project} />
        </TabsContent>

        <TabsContent value="files" className="pt-4">
          <DriveBrowser projectId={projectId} />
        </TabsContent>

        <TabsContent value="firmware" className="pt-4">
          <FirmwareVault projectId={projectId} />
        </TabsContent>

        <TabsContent value="mechanical" className="pt-4">
          <CadVault projectId={projectId} />
        </TabsContent>

        <TabsContent value="tasks" className="pt-4">
          <TaskBoard projectId={projectId} compact />
        </TabsContent>
      </Tabs>
      <ProjectDialog
        open={editing}
        onOpenChange={setEditing}
        editing={project}
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
          void queryClient.invalidateQueries({ queryKey: ["projects"] });
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <span className="w-40 text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function SnapshotCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof ClipboardList;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="size-4 text-primary" />
        <span className="text-sm">{label}</span>
      </div>
      <p className="mt-3 break-words text-lg font-semibold capitalize">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </Card>
  );
}

function ProjectAreaLink({
  value,
  label,
  icon: Icon,
  onOpen,
}: {
  value: string;
  label: string;
  icon: typeof ClipboardList;
  onOpen: (value: string) => void;
}) {
  return (
    <Button variant="outline" size="sm" onClick={() => onOpen(value)}>
      <Icon className="size-4" />
      {label}
    </Button>
  );
}
