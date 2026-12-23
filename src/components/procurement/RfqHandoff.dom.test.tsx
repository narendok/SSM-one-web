/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { vi, it, expect, afterEach } from "vitest";
import { CreateRfqDialog } from "@/routes/_authenticated/procurement.rfqs";
const state = vi.hoisted(() => ({ create: vi.fn(), approved: true }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({}) }));
vi.mock("@/lib/phase6.functions", () => ({ createRfq: state.create }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      order() {
        return this;
      },
      range() {
        const data =
          table === "vendors"
            ? [{ id: "v", name: "Supplier A" }]
            : state.approved
              ? [{ id: "r", request_number: "PR-15" }]
              : [];
        return { data, count: data.length };
      },
    }),
  },
}));
afterEach(() => {
  cleanup();
  state.create.mockReset();
  state.approved = true;
});
function setup() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <CreateRfqDialog open linked="r" actorId="u" onOpenChange={() => {}} onCreated={() => {}} />
    </QueryClientProvider>,
  );
  return client;
}
it("locks the source and requires an eligible vendor", async () => {
  setup();
  await screen.findByText("PR-15");
  expect(screen.queryByRole("combobox")).toBeNull();
  const button = screen.getByRole("button", { name: "Create RFQ" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(await screen.findByLabelText("Supplier A"));
  fireEvent.click(button);
  await vi.waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({
      data: { vendorIds: ["v"], purchaseRequestId: "r", terms: null, responseDueDate: null },
    }),
  );
});
it("does not downgrade revoked approval to a standalone RFQ", async () => {
  const client = setup();
  await screen.findByText("PR-15");
  fireEvent.click(await screen.findByLabelText("Supplier A"));
  state.approved = false;
  await client.invalidateQueries({ queryKey: ["approved_purchase_requests"] });
  await screen.findByText(/no longer approved/);
  expect((screen.getByRole("button", { name: "Create RFQ" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});
