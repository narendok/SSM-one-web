/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { PersonalOnboarding } from "./PersonalOnboarding";

const mocks = vi.hoisted(() => ({ update: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hr.functions", () => ({ updateEmployeeOnboardingItem: mocks.update }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
afterEach(cleanup);
it("identifies the employee, limits active assignments and re-reads completion", async () => {
  const task = {
    id: "step",
    title: "Issue badge",
    owner_user_id: "actor",
    owner_kind: "manager",
    is_required: true,
    due_date: "2020-01-01",
    status: "pending",
    onboarding: { status: "in_progress", employee: { display_name: "Sam", employee_code: "E10" } },
  };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    abortSignal: vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          task,
          { ...task, id: "other", owner_user_id: "other" },
          { ...task, id: "closed", onboarding: { status: "closed" } },
        ],
        count: 3,
        error: null,
      })
      .mockResolvedValue({ data: [], count: 0, error: null }),
  };
  mocks.from.mockReturnValue(query);
  mocks.update.mockResolvedValue({ id: "step", status: "completed" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PersonalOnboarding actor="actor" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Sam · E10")).toBeTruthy();
  expect(query.eq).toHaveBeenCalledWith("owner_user_id", "actor");
  expect(screen.getByText(/Overdue/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Mark complete" }));
  await waitFor(() => expect(screen.queryByText("Issue badge")).toBeNull());
  expect(mocks.update).toHaveBeenCalledWith({ data: { itemId: "step", status: "completed" } });
  expect(query.abortSignal).toHaveBeenCalledTimes(2);
  client.clear();
});

it.each([true, false])(
  "only shows restricted tasks after owner confirmation (%s)",
  async (confirmed) => {
    const task = {
      id: "it",
      onboarding_id: "abcdef123456",
      title: "Prepare laptop",
      owner_user_id: "actor",
      owner_kind: "it",
      onboarding: null,
    };
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      abortSignal: vi
        .fn()
        .mockResolvedValue({
          data: [task, { ...task, id: "closed", title: "Expired" }],
          count: 2,
          error: null,
        }),
    });
    mocks.rpc.mockResolvedValue(
      confirmed ? { data: ["it"], error: null } : { data: null, error: "unavailable" },
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PersonalOnboarding actor="actor" />
      </QueryClientProvider>,
    );
    if (confirmed) {
      expect(await screen.findByText("Onboarding abcdef12")).toBeTruthy();
      expect(screen.getByText("Prepare laptop")).toBeTruthy();
    } else {
      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(screen.queryByText("Prepare laptop")).toBeNull();
    }
    expect(screen.queryByText("Expired")).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith("my_active_onboarding_steps", {
      p_ids: ["it", "closed"],
    });
    client.clear();
  },
);
