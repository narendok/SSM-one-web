/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { AssignITStep } from "./AssignITStep";
const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(cleanup);
it("reviews current IT owner and saves against the displayed assignment", async () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockResolvedValue({
      data: [
        { id: "1", display_name: "Sam", user_id: "previous" },
        { id: "2", display_name: "Kai", user_id: "next" },
      ],
      count: 2,
      error: null,
    }),
  };
  db.from.mockReturnValue(query);
  db.rpc.mockResolvedValue({ data: "task", error: null });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AssignITStep
        actorId="hr"
        item={{
          id: "task",
          title: "Laptop",
          owner_user_id: "previous",
          owner_kind: "it",
          description: null,
          status: "pending",
          due_date: null,
          sort_order: 1,
          is_required: true,
        }}
      />
    </QueryClientProvider>,
  );
  expect(db.from).not.toHaveBeenCalled();
  await userEvent.click(screen.getByText("Review IT owner"));
  expect(await screen.findByText(/Current owner · Sam/)).toBeTruthy();
  expect(query.eq).toHaveBeenCalledWith("employment_status", "ACTIVE");
  await userEvent.selectOptions(screen.getByRole("combobox"), "next");
  await userEvent.click(screen.getByText("Save owner"));
  await waitFor(() =>
    expect(db.rpc).toHaveBeenCalledWith("assign_onboarding_it_step", {
      p_step: "task",
      p_previous: "previous",
      p_owner: "next",
    }),
  );
  client.clear();
});
