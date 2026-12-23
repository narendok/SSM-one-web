/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DepartmentWorkspaceQueues } from "./DepartmentWorkspaceQueues";

const { tasks } = vi.hoisted(() => ({ tasks: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, params }: { children: import("react").ReactNode; to: string; search?: { request?: string; tab?: string }; params?: { projectId?: string } }) =>
    <a href={to} data-request={search?.request} data-tab={search?.tab} data-project={params?.projectId}>{children}</a>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "lead" } }) }));
vi.mock("@/lib/tasks", async (original) => ({ ...await original<typeof import("@/lib/tasks")>(), fetchTasks: tasks }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ in: () => ({
    order: () => ({ limit: async () => ({
      data: [{ id: "purchase-1", request_number: "PR-01", status: "SUBMITTED" }], error: null,
    }) }),
  }) }) }) },
}));
afterEach(cleanup);

it("keeps approvals visible when department tasks cannot be loaded", async () => {
  tasks.mockRejectedValue(new Error("Task read unavailable"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><DepartmentWorkspaceQueues department="procurement" /></QueryClientProvider>);
  expect((await screen.findByRole("alert")).textContent).toContain("This queue could not be loaded");
  const request = await screen.findByRole("link", { name: /PR-01/ });
  expect(request.getAttribute("data-request")).toBe("purchase-1");
  expect(screen.queryByText("No past-due tasks are visible.")).toBeNull();
  expect(screen.getByText("Past-due tasks are unavailable.")).toBeTruthy();
});

it("shows actual Finance work, preserving hidden assignments and excluding other departments", async () => {
  const base = {department:"hardware",department_id:"fin",department_record:{id:"fin",code:"FIN",name:"Finance"},
    priority:"normal",status:"in_review",assignee_id:"member",due_date:null};
  tasks.mockResolvedValue([
    {...base,id:"review",title:"Review bill"},
    {...base,id:"blocked",title:"Reconcile invoice",status:"blocked",assignee_id:null},
    {...base,id:"done",title:"Paid bill",status:"done",assignee_id:null},
    {...base,id:"other",title:"Other work",department_id:"other"},
  ]);
  render(<QueryClientProvider client={new QueryClient()}><DepartmentWorkspaceQueues department="finance" /></QueryClientProvider>);
  const review = within(await screen.findByRole("region",{name:"Awaiting review"}));
  expect(review.getByText("Review bill")).toBeTruthy();
  expect(review.getByText(/Assigned member unavailable/)).toBeTruthy();
  const unassigned = within(screen.getByRole("region",{name:"Unassigned"}));
  expect(unassigned.getAllByRole("link")).toHaveLength(1);
  expect(unassigned.getByText("Reconcile invoice")).toBeTruthy();
  expect(within(screen.getByRole("region",{name:"Blocked"})).getByText("Reconcile invoice")).toBeTruthy();
  expect(screen.queryByText("Other work")).toBeNull();
  expect(screen.queryByText("Paid bill")).toBeNull();
  expect(screen.queryByText("No pending approvals or gates are visible to you.")).toBeNull();
});
