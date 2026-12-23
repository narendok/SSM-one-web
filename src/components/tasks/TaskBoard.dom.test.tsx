/** @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskBoard } from "./TaskBoard";

const identity = vi.hoisted(() => ({id:"task-user", permissions: [] as string[], listeners:new Set<() => void>()}));
vi.mock("@/hooks/useAuth", async () => {
  const {useSyncExternalStore} = await import("react");
  return {useAuth: () => ({user:{id:useSyncExternalStore(listener => {
    identity.listeners.add(listener);
    return () => { identity.listeners.delete(listener); };
  }, () => identity.id)},permissions:identity.permissions,loading:false})};
});
const fetchTasks = vi.fn();

vi.mock("@/lib/tasks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/tasks")>("@/lib/tasks");
  return { ...actual, fetchTasks: (...args: unknown[]) => fetchTasks(...args) };
});

vi.mock("./TaskDialog", () => ({ TaskDialog: () => null }));
vi.mock("./TaskDrawer", () => ({
  TaskDrawer: ({ task, onOpenChange }: { task: { title: string } | null; onOpenChange: (open: boolean) => void }) => task ? <div role="dialog"><span>{task.title}</span><button onClick={() => onOpenChange(false)}>Close task</button></div> : null,
}));

const tasks = [{
  id: "task-1", title: "Project route task", description: null, project_id: "project-123", department: "hardware", department_id: null,
  priority: "medium", status: "todo", assignee_id: "member-1", due_date: "2026-10-18", estimated_hours: null, logged_hours: null,
  ppap_element: null, drive_node_id: null, pcb_task_id: null, purchase_request_id: null, qms_capa_id: null, customer_complaint_id: null,
  sort_order: 1, created_by: null, created_at: "2026-10-09T00:00:00Z", updated_at: "2026-10-09T00:00:00Z",
  assignee: { id: "member-1", name: "Ada", email: "ada@example.test", department: "hardware", department_id: null },
  project: { id: "project-123", name: "Project One", code: "PROJECT-2026-0005", color: "blue" },
}];

function renderBoard(initialEntry: string, embedded: boolean, setupFetch: () => void = () => fetchTasks.mockResolvedValue(tasks), departmentId?: string, readOnly = false, signedInEmail?: string) {
  setupFetch();
  const root = createRootRoute({ component: Outlet });
  const authenticated = createRoute({ getParentRoute: () => root, id: "_authenticated", component: Outlet });
  const tasksLayout = createRoute({ getParentRoute: () => authenticated, path: "tasks", component: Outlet });
  const globalTasks = createRoute({ getParentRoute: () => tasksLayout, path: "/", validateSearch: (search) => search as { assignee?: string; task?: string }, component: () => <TaskBoard signedInEmail={signedInEmail} /> });
  const projectTasks = createRoute({ getParentRoute: () => root, path: "projects/$projectId", component: () => embedded ? <TaskBoard projectId="project-123" compact departmentId={departmentId} readOnly={readOnly} /> : null });
  const router = createRouter({ routeTree: root.addChildren([authenticated.addChildren([tasksLayout.addChildren([globalTasks])]), projectTasks]), history: createMemoryHistory({ initialEntries: [initialEntry] }) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { client, router };
}

afterEach(() => {
  cleanup();
  identity.permissions = [];
  fetchTasks.mockReset();
});

describe("TaskBoard route ownership", () => {
  it("opens and closes a project task without changing the embedded project route", async () => {
    const user = userEvent.setup();
    const { router } = renderBoard("/projects/project-123", true);
    await user.click((await screen.findAllByText("Project route task"))[1]);
    expect(router.state.location.pathname).toBe("/projects/project-123");
    expect(router.state.location.search).toEqual({});
    await user.click(screen.getByRole("button", { name: "Close task" }));
    expect(router.state.location.pathname).toBe("/projects/project-123");
    expect(router.state.location.search).toEqual({});
  });

  it("preserves standalone task deep links and clears only the assignee filter", async () => {
    const user = userEvent.setup();
    const { router } = renderBoard("/tasks?assignee=member-1&task=task-1", false);
    await screen.findByText("Clear assignee");
    expect(router.state.location.search).toEqual({ assignee: "member-1", task: "task-1" });
    await user.click(screen.getByRole("button", { name: "Clear assignee" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ task: "task-1" }));
    expect(router.state.location.pathname).toBe("/tasks");
  });
});

describe("TaskBoard task reads", () => {
  it("does not count an inaccessible assignee join as an unassigned task", async () => {
    renderBoard("/projects/project-123", true, () => fetchTasks.mockResolvedValue([{ ...tasks[0], assignee: null }]));
    await screen.findByText("0 unassigned");
    expect(screen.getAllByText("Assigned member unavailable").length).toBeGreaterThan(0);
    expect(screen.queryByText("Ada")).toBeNull();
  });
  it("summarizes only visible project task statuses, assignees, and due dates", async () => {
    renderBoard("/projects/project-123", true);

    expect((await screen.findAllByText("Visible project tasks")).length).toBeGreaterThan(0);
    expect(screen.getByText("1 task currently visible to you.")).toBeTruthy();
    expect(screen.getByText("To do: 1")).toBeTruthy();
    expect(screen.getByText("In progress: 0")).toBeTruthy();
    expect(screen.getAllByText("Ada").length).toBeGreaterThan(0);
    expect(screen.getByText("Due 2026-10-18")).toBeTruthy();
  });

  it("keeps an accessible project empty state distinct from a failed task read", async () => {
    renderBoard("/projects/project-123", true, () => fetchTasks.mockResolvedValue([]));

    expect(await screen.findByText("No project tasks are currently visible to you.")).toBeTruthy();
    expect(screen.queryByText("Project task summary unavailable")).toBeNull();
  });

  it("shows an initial read failure without an empty task count or empty-state message, then retries successfully", async () => {
    const user = userEvent.setup();
    renderBoard("/tasks", false, () => {
      fetchTasks.mockRejectedValueOnce(new Error("Read unavailable")).mockResolvedValueOnce(tasks);
    });

    expect((await screen.findByRole("alert")).textContent).toContain("These records could not be loaded. Read unavailable");
    expect(screen.queryByText("0 tasks")).toBeNull();
    expect(screen.queryByText("No tasks match.")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect((await screen.findByText("Project route task")).textContent).toBe("Project route task");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("1 task")).toBeTruthy();
  });

  it("shows a project summary failure without presenting an empty project state", async () => {
    renderBoard("/projects/project-123", true, () => fetchTasks.mockRejectedValue(new Error("Read unavailable")));

    expect(await screen.findByText("Project task summary unavailable")).toBeTruthy();
    expect(screen.getByText("Visible project tasks could not be loaded. Read unavailable")).toBeTruthy();
    expect(screen.queryByText("No project tasks are currently visible to you.")).toBeNull();
  });

  it("keeps cached tasks visible when a refresh fails", async () => {
    const { client } = renderBoard("/tasks", false, () => {
      fetchTasks.mockResolvedValueOnce(tasks).mockRejectedValueOnce(new Error("Refresh unavailable"));
    });

    expect((await screen.findByText("Project route task")).textContent).toBe("Project route task");

    await client.invalidateQueries({ queryKey: ["project_tasks", "all"] });

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("These records could not be refreshed. Refresh unavailable"));
    expect(screen.getByText("Project route task")).toBeTruthy();
    expect(screen.getByText("1 task · refresh failed")).toBeTruthy();
  });
});
describe('TaskBoard canonical department scope', () => {
  it('excludes other and unassigned departments from the project workspace and summary', async () => {
    renderBoard('/projects/project-123', true, () => fetchTasks.mockResolvedValue([
      { ...tasks[0], department_id: 'department-hardware', title: 'Hardware scoped work' },
      { ...tasks[0], id: 'other', department_id: 'department-production', title: 'Other department work' },
      { ...tasks[0], id: 'legacy', department_id: null, title: 'Unresolved department work' },
    ]), 'department-hardware');
    await screen.findAllByText('Hardware scoped work');
    expect(screen.queryByText('Other department work')).toBeNull();
    expect(screen.queryByText('Unresolved department work')).toBeNull();
    expect(fetchTasks).toHaveBeenCalledWith('project-123', 'department-hardware');
  });
});

it("keeps basic task details readable without mounting task mutation editors", async () => {
  const user = userEvent.setup();
  renderBoard("/projects/project-123", true, () => fetchTasks.mockResolvedValue(tasks), undefined, true);
  await screen.findByText("Read-only task view");
  expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  await user.click((await screen.findAllByText("Project route task"))[1]);
  expect(await screen.findByText("Read-only internal task details")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Close task" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Save|Edit|Delete/ })).toBeNull();
});

it("counts only open tasks assigned to the signed-in account", async () => {
  const base = tasks[0];
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  renderBoard("/tasks", false, () => fetchTasks.mockResolvedValue([
    { ...base, due_date: today },
    { ...base, id: "overdue", status: "blocked", due_date: "2000-01-01" },
    { ...base, id: "closed", status: "done", due_date: today },
    { ...base, id: "other", assignee_id: "member-2", assignee: { ...base.assignee, id: "member-2", email: "other@example.test" }, due_date: today },
  ]), undefined, false, "ADA@example.test");

  await screen.findByRole("heading", { name: "My daily task summary" });
  for (const label of ["Due today", "Overdue", "Blocked"]) {
    expect(screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent).toBe("1");
  }
  fireEvent.click(screen.getByRole("button", { name: "Show my blocked tasks" }));
  expect(screen.getAllByRole("row")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Clear daily task filter" }));
  expect(screen.getAllByRole("row")).toHaveLength(5);
});
it("explains missing task links and opens the requested task after retry", async () => {
  const user = userEvent.setup();
  renderBoard("/tasks?task=task-1", false, () => fetchTasks.mockResolvedValueOnce([]).mockResolvedValue(tasks));
  await user.click(await screen.findByRole("button",{name:"Retry task"}));
  expect((await screen.findByRole("dialog")).textContent).toContain(tasks[0].title);
  expect(screen.queryByText(/linked task is unavailable/)).toBeNull();
});

it("combines personal work queues with search and preserves tasks without deadlines", async () => {
  const base = tasks[0];
  const user = userEvent.setup();
  renderBoard("/tasks", false, () => fetchTasks.mockResolvedValue([
    {...base, title:"Review circuit", status:"in_review", due_date:null},
    {...base, id:"second", title:"Review enclosure", status:"in_review"},
    {...base, id:"third", title:"Closed", status:"done", due_date:null},
    {...base, id:"fourth", title:"Unassigned circuit", assignee_id:null, assignee:null, due_date:null},
  ]), undefined, false, "ada@example.test");
  await user.click(await screen.findByRole("button",{name:"Show my in review tasks"}));
  expect(screen.getAllByRole("row")).toHaveLength(3);
  await user.type(screen.getByPlaceholderText(/Search tasks/), "circuit");
  expect(screen.getAllByRole("row")).toHaveLength(2);
  expect(screen.getByRole("button",{name:"Show my no due date tasks"}).textContent).toBe("1");
  await user.click(screen.getByRole("button",{name:"Unassigned · 1"}));
  expect(screen.getByText("Unassigned circuit")).toBeTruthy();
  expect(screen.queryByText("Review circuit")).toBeNull();
});

it("excludes completed tasks from open project dates and assignment queues", async () => {
  renderBoard("/projects/project-123", true, () => fetchTasks.mockResolvedValue([
    {...tasks[0], status:"done", assignee_id:null, assignee:null},
  ]));
  expect(await screen.findByText("No due dates are recorded for visible open tasks.")).toBeTruthy();
  expect(screen.getByText("0 unassigned")).toBeTruthy();
  expect(screen.getByText("Done: 1")).toBeTruthy();
});

it("isolates task rows and search state across account changes in the same session", async () => {
  const user = userEvent.setup();
  let resolveNext!: (rows:typeof tasks) => void;
  const pending = new Promise<typeof tasks>(resolve => { resolveNext = resolve; });
  renderBoard("/tasks", false, () => fetchTasks.mockResolvedValueOnce(tasks).mockReturnValue(pending));
  await screen.findByText("Project route task");
  const search = screen.getByPlaceholderText(/Search tasks/);
  await user.type(search,"Project route task");
  await act(async () => {
    identity.id = "next-account";
    identity.listeners.forEach(listener => listener());
  });
  expect(screen.queryByText("Project route task")).toBeNull();
  expect(screen.getByPlaceholderText(/Search tasks/)).toHaveProperty("value","");
  await act(async () => resolveNext([{...tasks[0],title:"Second account work"}]));
  expect(await screen.findByText("Second account work")).toBeTruthy();
  identity.id = "task-user";
});

it.each([true, false])("scopes the actual task drawer complaint link to Service access (%s)", async allowed => {
  const { TaskDrawer } = await vi.importActual<typeof import("./TaskDrawer")>("./TaskDrawer");
  identity.permissions = allowed ? ["customer_service.view", "procurement.view", "qms.view"] : [];
  const id = "01a4e204-0000-4000-8000-000000000001";
  const task = { ...tasks[0], project: null, customer_complaint_id: id,
    purchase_request: {id, request_number: "PR-44", status:"OPEN"}, qms_capa: {id, capa_code:"CAPA-33", title:"Quality", status:"OPEN"},
    customer_complaint: { id, complaint_code: "CMP-47", title: "Repair request", status: "OPEN" },
  } as import("@/lib/tasks").ProjectTask;
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const key of ["task_checklist", "task_activity"]) client.setQueryData([key, task.id, identity.id], []);
  const root = createRootRoute({component: Outlet});
  const home = createRoute({getParentRoute: () => root, path: "/", component: () =>
    <TaskDrawer actorId={identity.id} task={task} onOpenChange={vi.fn()} onEdit={vi.fn()} />});
  const service = createRoute({getParentRoute: () => root, path: "/customer-service/complaints"});
  const router = createRouter({routeTree: root.addChildren([home, service]), history: createMemoryHistory({initialEntries:["/"]})});
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  await screen.findByRole("dialog");
  if (allowed) expect(screen.getByRole("link", {name: /CMP-47/}).getAttribute("href")).toBe("/customer-service/complaints?complaint=" + id);
  else expect(screen.queryByText(/CMP-47/)).toBeNull();
  if (allowed) {
    expect(screen.getByRole("link", {name:/PR-44/}).getAttribute("href")).toBe("/procurement/requests?request=" + id);
    expect(screen.getByRole("link", {name:/CAPA-33/}).getAttribute("href")).toBe("/qms/capa?capa=" + id);
  } else expect(screen.queryByText(/PR-44|CAPA-33/)).toBeNull();
});
