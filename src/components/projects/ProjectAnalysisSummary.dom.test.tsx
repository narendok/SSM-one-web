/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectAnalysisSummary } from "./ProjectAnalysisSummary";
import type { Project } from "@/lib/projects";
const reads = vi.hoisted(() => ({ tasks: vi.fn(), departments: vi.fn() }));
vi.mock("@/lib/tasks", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/tasks")>(), fetchTasks: reads.tasks, fetchCanonicalDepartments: reads.departments }));
vi.mock("./ProjectOperationalTabs", () => ({ ProjectRequirementContext: () => <p>Linked baseline context</p> }));
vi.mock("./ProjectApprovedBaseline", () => ({ ProjectApprovedBaseline: () => <p>Approved internal source</p> }));
vi.mock("./RecordedLifecycleStages", () => ({ RecordedLifecycleStages: ({ projectId, actorId, readOnly, heading }: { projectId: string; actorId: string; readOnly: boolean; heading: string }) => <section aria-label="Project flow test double">{heading} · {projectId} · {actorId} · {String(readOnly)}</section> }));
const project = { id: "project-one", project_stage: "PILOT", health_status: "GREEN", priority: "medium", requirement_baseline_id: null } as Project;
function mount(record = project) { return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProjectAnalysisSummary project={record} actorId="project-owner" /></QueryClientProvider>); }
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("groups by canonical department and preserves the same task identity and review status", async () => {
  reads.departments.mockResolvedValue([{ id: "dep-1", name: "Hardware" }, { id: "dep-2", name: "Software" }]);
  reads.tasks.mockResolvedValue([{ id: "t1", title: "Review pinout", department_id: "dep-1", department: "software", status: "in_review", assignee_id: null, due_date: "2026-10-20" }]);
  mount(); await screen.findByText(/Hardware/);
  expect(screen.getByText(/Hardware/).textContent).toContain("1 visible tasks");
  expect(screen.getByText(/Software/).textContent).toContain("0 visible tasks");
  expect(screen.getAllByText(/In review/).length).toBeGreaterThan(0);
  expect(reads.tasks).toHaveBeenCalledWith("project-one");
  expect(screen.getByLabelText("Project flow test double").textContent).toContain("Project flow · recorded stages and handoffs · project-one · project-owner · true");
  expect(screen.queryByRole("button", { name: /Save|Publish|Approve/ })).toBeNull();
});
it("does not turn denied task reads into zero blockers or empty department work", async () => {
  reads.departments.mockResolvedValue([{ id: "dep-1", name: "Hardware" }]); reads.tasks.mockRejectedValue(new Error("denied"));
  mount(); await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("summaries unavailable"));
  expect(screen.queryByText("No blocked tasks visible")).toBeNull(); expect(screen.queryByText("No visible project tasks.")).toBeNull();
});
it("does not infer department scope for unclassified tasks", async () => {
  reads.departments.mockResolvedValue([{ id: "dep-1", name: "Hardware" }]); reads.tasks.mockResolvedValue([{ id: "t1", title: "Unclassified", department_id: null, department: "hardware", status: "blocked", assignee_id: null }]);
  mount(); await screen.findByText(/Tasks without a canonical department/);
  expect(screen.getByText(/Hardware/).textContent).toContain("0 visible tasks");
  expect(screen.getAllByText("Unclassified")).toHaveLength(2);
});



it("shows recorded project context and permits only ordinary external design references", async () => {
  reads.departments.mockResolvedValue([]); reads.tasks.mockResolvedValue([]);
  mount({ ...project, project_type: "CUSTOM_PROJECT", revision: "TEST-01", design_link: "https://example.com/design/revision-1" });
  expect(screen.getByText("CUSTOM PROJECT · Revision TEST-01")).toBeTruthy();
  const reference = screen.getByRole("link", { name: "Open design reference" });
  expect(reference.getAttribute("href")).toBe("https://example.com/design/revision-1");
  expect(reference.getAttribute("rel")).toBe("noopener noreferrer");
});
it.each(["javascript:alert(1)", "data:text/html,test", "https://user:password@example.com/design", "", "/internal-path"])("does not turn an unsupported recorded design URL into a link: %s", design_link => {
  reads.departments.mockResolvedValue([]); reads.tasks.mockResolvedValue([]);
  mount({ ...project, revision: null, design_link });
  expect(screen.queryByRole("link", { name: "Open design reference" })).toBeNull();
  expect(screen.getByText("Design reference unavailable")).toBeTruthy();
  expect(screen.getByText(/Revision not recorded/)).toBeTruthy();
});

it("keeps the internal approved source and handover out of client preview", async () => {
  reads.departments.mockResolvedValue([]);
  reads.tasks.mockResolvedValue([]);
  const user = userEvent.setup();
  mount({ ...project, requirement_baseline_id: "baseline-one" });
  expect(screen.getByText("Approved internal source")).toBeTruthy();
  expect(screen.getByText("Linked baseline context")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Client preview" }));
  expect(screen.queryByText("Approved internal source")).toBeNull();
  expect(screen.queryByText("Linked baseline context")).toBeNull();
});

it("excludes private project details, task summaries and design links from client preview", async () => {
  reads.departments.mockResolvedValue([{id:"d",name:"Private department"}]);
  reads.tasks.mockResolvedValue([
    {id:"t1", title:"Supplier dispute", status:"blocked", department_id:"d", due_date:"2026-10-01"},
    {id:"t2", title:"Review internal margins", status:"in_progress", department_id:"d", due_date:"2026-10-02"},
  ]);
  const user = userEvent.setup();
  const view = mount({...project, code:"PRJ-TLM-001", design_link:"https://example.org/private", revision:"confidential"});
  await screen.findByText(/Private department/);
  expect(screen.getAllByText("Review internal margins").length).toBeGreaterThan(2);
  expect(screen.queryByText(/Locked · R1/)).toBeNull();
  await user.click(screen.getByRole("button", {name:"Client preview"}));
  expect(screen.getByText(/No approved client updates/)).toBeTruthy();
  expect(view.container.textContent).not.toMatch(/Private department|Supplier dispute|internal margins|confidential|2026-10|OEM technical baseline/);
  expect(screen.queryByRole("link")).toBeNull();
  await user.click(screen.getByRole("button", {name:"Internal view"}));
  expect(screen.getByRole("link", {name:"Open design reference"})).toBeTruthy();
});

it("keeps example highlights in the demo without internal remarks or invented task progress", async () => {
  reads.departments.mockResolvedValue([]);
  reads.tasks.mockResolvedValue([]);
  const user = userEvent.setup();
  mount({...project, id:"prj-tlm-001", code:"PRJ-TLM-001"});
  await screen.findByText("No tasks visible");
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("Locked · R1 Baseline")).toBeTruthy();
  await user.click(screen.getByRole("button", {name:"Client preview"}));
  expect(screen.getByText(/Example client highlights/)).toBeTruthy();
  expect(screen.getByText(/OEM technical baseline/)).toBeTruthy();
  expect(screen.queryByText(/Internal Remark/)).toBeNull();
});
