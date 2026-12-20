/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OperationalListPage, type OperationalConfig } from "./OperationalListPage";

const state = vi.hoisted(() => ({
  actor: "finance-a",
  canEdit: false,
  milestoneStatus: "DRAFT",
  reads: [] as string[],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: state.actor } }) }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: import("react").ReactNode }) =>
    state.canEdit ? children : null,
}));
vi.mock("@/lib/phase6.functions", () => ({
  reviewPhase6Record: vi.fn(),
  savePhase6Record: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: async () => {
          const actor = state.actor;
          state.reads.push(actor);
          return {
            data: [
              {
                id: actor,
                status: state.milestoneStatus,
                milestone_type:
                  actor === "finance-a" ? "First account milestone" : "Second account milestone",
              },
            ],
            error: null,
          };
        },
      }),
    }),
  },
}));

const config: OperationalConfig = {
  title: "Payment milestones",
  description: "Finance acceptance fixture",
  table: "payment_milestones",
  columns: [{ key: "milestone_type", label: "Milestone" }],
  inputs: [],
};

afterEach(() => {
  cleanup();
  state.actor = "finance-a";
  state.reads.length = 0;
  state.canEdit = false;
  state.milestoneStatus = "DRAFT";
});

it("fetches fresh register data on account switch even with a warm query cache", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const page = () => (
    <QueryClientProvider client={client}>
      <OperationalListPage config={config} />
    </QueryClientProvider>
  );
  const view = render(page());
  expect(await screen.findByText("First account milestone")).toBeTruthy();

  state.actor = "finance-b";
  view.rerender(page());
  expect(screen.queryByText("First account milestone")).toBeNull();
  await waitFor(() => expect(screen.getByText("Second account milestone")).toBeTruthy());
  expect(state.reads).toEqual(["finance-a", "finance-b"]);
});

it.each([
  ["DRAFT", true],
  ["BLOCKED", true],
  ["APPROVED", false],
])("requires approval before a %s milestone can be marked paid", async (status, disabled) => {
  state.canEdit = true;
  state.milestoneStatus = status;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OperationalListPage
        config={{
          ...config,
          review: { type: "payment_milestone", decisions: [{ value: "PAID", label: "Mark paid" }] },
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Decide" }));
  const markPaid = await screen.findByRole("button", { name: "Mark paid" });
  expect((markPaid as HTMLButtonElement).disabled).toBe(disabled);
});
