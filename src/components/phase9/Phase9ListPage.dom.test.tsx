/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Phase9ListPage, type Phase9Config } from "./Phase9ListPage";

const mock = vi.hoisted(() => ({
  eligibility: "REVIEW_REQUIRED",
  notes: null as string | null,
  decide: vi.fn(),
  canEdit: true,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "service-reviewer" } }) }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: import("react").ReactNode }) =>
    mock.canEdit ? children : null,
}));
vi.mock("@/lib/phase9.functions", () => ({
  recordWarrantyEligibility: mock.decide,
  savePhase9Record: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: async () => ({
          data: [
            {
              id: "claim",
              claim_code: "WAR-1",
              eligibility_status: mock.eligibility,
              eligibility_notes: mock.notes,
              status: "OPEN",
            },
          ],
          error: null,
        }),
      }),
    }),
  },
}));

const config: Phase9Config = {
  eyebrow: "Customer Service",
  title: "Warranty claims",
  description: "Warranty register",
  table: "customer_warranty_claims",
  columns: [
    { key: "claim_code", label: "Claim" },
    { key: "eligibility_status", label: "Eligibility" },
  ],
  inputs: [],
};

afterEach(() => {
  cleanup();
  mock.eligibility = "REVIEW_REQUIRED";
  mock.notes = null;
  mock.canEdit = true;
  mock.decide.mockReset();
});

function renderRegister() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={config} />
    </QueryClientProvider>,
  );
}

it("requires evidence and reads back the recorded decision on the same open claim", async () => {
  mock.decide.mockImplementation(async ({ data }) => {
    mock.eligibility = data.eligibility;
    mock.notes = data.notes;
    return { id: data.claimId };
  });
  renderRegister();
  fireEvent.click(await screen.findByRole("button", { name: "Review eligibility" }));
  const decision = screen.getByRole("button", { name: "In warranty" }) as HTMLButtonElement;
  expect(decision.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Decision evidence"), {
    target: { value: "Dispatch and coverage verified" },
  });
  fireEvent.click(decision);
  expect(await screen.findByText("IN WARRANTY")).toBeTruthy();
  expect(screen.getByText("Dispatch and coverage verified")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review eligibility" })).toBeNull();
  expect(mock.decide).toHaveBeenCalledWith({
    data: { claimId: "claim", eligibility: "IN_WARRANTY", notes: "Dispatch and coverage verified" },
  });
});

it("keeps the register readable for staff without edit permission", async () => {
  mock.canEdit = false;
  renderRegister();
  expect(await screen.findByText("WAR-1")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review eligibility" })).toBeNull();
});
