/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DepartmentWorkspaceQueues } from "./DepartmentWorkspaceQueues";

const { tasks } = vi.hoisted(() => ({ tasks: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: import("react").ReactNode; to: string }) =>
    <a href={to}>{children}</a>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "lead" } }) }));
vi.mock("@/lib/tasks", () => ({ fetchTasks: tasks, OPEN_TASK_STATUSES: ["open"] }));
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
  expect(await screen.findByRole("link", { name: /PR-01/ })).toBeTruthy();
  expect(screen.queryByText("No past-due tasks are visible.")).toBeNull();
  expect(screen.getByText("Past-due tasks are unavailable.")).toBeTruthy();
});
