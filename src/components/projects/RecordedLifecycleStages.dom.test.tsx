/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordedLifecycleStages } from "./RecordedLifecycleStages";

const route = vi.hoisted(() => ({hash:""}));
const { stageRead, dependencyRead, taskRead } = vi.hoisted(() => ({
  taskRead: vi.fn(),
  stageRead: vi.fn(),
  dependencyRead: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: table === "project_tasks" ? (field: string, id: string) => ({in: (key:string, ids:string[]) => taskRead(field,id,key,ids)}) : stageRead,
        in: dependencyRead,
      }),
    }),
  },
}));
vi.mock("@tanstack/react-router", () => ({
  useLocation: () => route.hash,
  Link: ({ to, search, params, children }: { to:string; search?:Record<string, unknown>; params?:Record<string, string>; children:React.ReactNode }) => {
    const path = Object.entries(params ?? {}).reduce((value, [key, item]) => value.replace(`$${key}`, item), to);
    const query = new URLSearchParams(Object.entries(search ?? {}).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])).toString();
    return <a href={path + (query ? "?" + query : "")}>{children}</a>;
  },
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-stage-work.functions", () => ({
  readProjectStageWorkAvailability: async () => false,
  listMyProjectStageReviewIds: async () => [],
  listProjectStageHandovers: async () => [],
  advanceProjectStageWork: vi.fn(),
}));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: () => null }));
afterEach(() => {
  cleanup();
  route.hash = "";
  vi.resetAllMocks();
});

const design = {
  id: "design",
  status: "in_progress",
  lifecycle_template_version: 2,
  stage: { stage_code: "DESIGN", title: "Design", sort_order: 20, requires_gated_handover: true, owning_department: { name: "Engineering" }, reviewer_department: { name: "Quality" } },
  owner: { display_name: "Engineering Lead" },
  predecessor_record_id: "scope",
};
const scope = {
  id: "scope",
  status: "completed",
  stage: { stage_code: "SCOPE", title: "Scope", sort_order: 10 },
};

function mount(readOnly = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordedLifecycleStages actorId="employee" projectId="project" readOnly={readOnly} heading={readOnly ? "Project flow" : undefined} />
    </QueryClientProvider>,
  );
}

it("orders actual records and shows recorded assignments and only visible predecessors", async () => {
  stageRead.mockResolvedValue({ data: [design, scope], error: null });
  dependencyRead.mockResolvedValue({
    data: [
      { project_stage_record_id: "design", predecessor_stage_record_id: "scope" },
      { project_stage_record_id: "design", predecessor_stage_record_id: "hidden-id" },
    ],
    error: null,
  });
  mount();

  expect(await screen.findByText("Engineering Lead")).toBeTruthy();
  expect(screen.getByText("Engineering")).toBeTruthy();
  expect(screen.getByText("Quality")).toBeTruthy();
  expect(screen.getByText("Gated handover required")).toBeTruthy();
  const list = await screen.findByRole("list", { name: "Predecessor stages" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  expect(within(list).getByText("SCOPE · Scope · completed")).toBeTruthy();
  expect(within(list).getByText("Linked predecessor details unavailable")).toBeTruthy();
  expect(screen.queryByText("hidden-id")).toBeNull();
  expect(stageRead).toHaveBeenCalledWith("project_id", "project");
  expect(dependencyRead).toHaveBeenCalledWith("project_stage_record_id", ["scope", "design"]);
});

it("preserves visible stage records when dependency access fails", async () => {
  stageRead.mockResolvedValue({ data: [scope], error: null });
  dependencyRead.mockResolvedValue({ data: null, error: { message: "denied" } });
  mount();
  expect(await screen.findByText("Linked stage dependencies could not be loaded.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "SCOPE · Scope" })).toBeTruthy();
});

it("links visible work by exact project and task without leaking unrelated or hidden records", async () => {
  stageRead.mockResolvedValue({data:[{...design,linked_task_id:"task-a"},{...scope,linked_task_id:"task-b"}],error:null});
  dependencyRead.mockResolvedValue({data:[],error:null});
  taskRead.mockResolvedValue({data:[
    {id:"task-a",project_id:"project",title:"Confirm connector",status:"in_review",due_date:"2026-10-25"},
    {id:"task-b",project_id:"another",title:"Private task",status:"done",due_date:null},
  ],error:null});
  mount();
  const link = await screen.findByRole("link",{name:"Confirm connector"});
  expect(link.getAttribute("href")).toBe("/tasks?task=task-a");
  expect(taskRead).toHaveBeenCalledWith("project_id","project","id",["task-a","task-b"]);
  expect(screen.getByText("Due 2026-10-25")).toBeTruthy();
  expect(screen.getByText("in review")).toBeTruthy();
  expect(screen.queryByText("Private task")).toBeNull();
  expect(screen.getByText("Linked task unavailable")).toBeTruthy();
});

it("retries failed task reads without reloading the stage", async () => {
  stageRead.mockResolvedValue({data:[{...scope,linked_task_id:"task"}],error:null});
  dependencyRead.mockResolvedValue({data:[],error:null});
  taskRead.mockResolvedValueOnce({data:null,error:new Error("denied")})
    .mockResolvedValueOnce({data:[{id:"task",project_id:"project",title:"Test board",status:"blocked"}],error:null});
  mount();
  const retry = await screen.findByRole("button",{name:"Retry linked tasks"});
  expect(screen.getByText("SCOPE · Scope")).toBeTruthy();
  retry.click();
  expect(await screen.findByRole("link",{name:"Test board"})).toBeTruthy();
  expect(stageRead).toHaveBeenCalledTimes(1);
});

it("shows the same recorded flow read-only in project overview and links to lifecycle controls", async () => {
  stageRead.mockResolvedValue({ data: [{ ...design, status: "IN_PROGRESS" }], error: null });
  dependencyRead.mockResolvedValue({ data: [], error: null });
  mount(true);

  expect(await screen.findByRole("heading", { name: "DESIGN · Design" })).toBeTruthy();
  const controls = screen.getByRole("link", { name: "Open lifecycle controls" });
  expect(controls.getAttribute("href")).toBe("/projects/project?tab=lifecycle");
  expect(screen.getByText(/Missing records are not inferred/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Assign|Start|Submit|Review|Accept/ })).toBeNull();
});

it.each(["match", "wrong revision", "ambiguous", "hidden"])("locates only the exact stage for a task link: %s", async (scenario) => {
  route.hash = "task-t1";
  const stage = {...design, linked_task_id:"t1", lifecycle_template_id:"tpl", lifecycle_template_stage_id:"step"};
  stageRead.mockResolvedValue({data:scenario === "ambiguous" ? [stage,{...stage,id:"other"}] : [stage],error:null});
  dependencyRead.mockResolvedValue({data:[],error:null});
  taskRead.mockResolvedValue({data:scenario === "hidden" ? [] : [{
    id:"t1", project_id:"project", title:"Check fit", status:"todo",
    lifecycle_source_key: scenario === "wrong revision" ? "lifecycle:tpl:1:step" : "lifecycle:tpl:2:step",
  }],error:null});
  mount();
  if (scenario === "match") {
    expect((await screen.findByRole("link",{name:"Check fit"})).closest("li")?.getAttribute("aria-current")).toBe("location");
  } else {
    expect(await screen.findByText(/unique linked stage could not be verified/)).toBeTruthy();
    expect(document.querySelector('[aria-current="location"]')).toBeNull();
    if (scenario !== "ambiguous") expect(screen.queryByText("Check fit")).toBeNull();
  }
});
