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
      data: {
        requestKey: expect.any(String),
        vendorIds: ["v"],
        purchaseRequestId: "r",
        terms: null,
        responseDueDate: null,
      },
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
import { CreateQuotationDialog } from "@/routes/_authenticated/procurement.rfqs";
it("blocks supplier selection without invitations and clears a previous RFQ's draft", () => {
  const client = new QueryClient();
  const dialog = (id: string) => (
    <QueryClientProvider client={client}>
      <CreateQuotationDialog
        key={id}
        rfq={{
          id,
          rfq_number: id,
          status: "SENT",
          created_at: "",
          terms: null,
          response_due_date: null,
          vendors: [],
        }}
        onOpenChange={() => {}}
        onCreated={() => {}}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(dialog("A"));
  expect(screen.getByText(/No approved invited supplier/)).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Save quotation" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "usd" } });
  expect(screen.getByDisplayValue("USD")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Payment terms"), { target: { value: "first draft" } });
  expect(screen.getByDisplayValue("first draft")).toBeTruthy();
  rerender(dialog("B"));
  expect(screen.getByDisplayValue("INR")).toBeTruthy();
  expect(screen.queryByDisplayValue("first draft")).toBeNull();
});
