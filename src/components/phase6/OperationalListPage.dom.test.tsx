/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { savePhase6Record } from "@/lib/phase6.functions";
import { OperationalListPage, type OperationalConfig } from "./OperationalListPage";

const state = vi.hoisted(() => ({
  actor: "finance-a",
  canEdit: false,
  milestoneStatus: "DRAFT",
  reads: [] as string[],
  receiptReads: [] as Array<[string, string]>,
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
    from: (table: string) => ({
      select: () => ({
        eq: () => Object.assign((async () => ({ data: [], error: null }))(), { order: async () => ({
          data: [{ id: "vendor-a", name: "Vendor A" }, { id: "vendor-b", name: "Vendor B" }],
          error: null,
        }) }),
        neq: () => {
          const query = { eq: () => query, order: async () => ({
          data: [{ id: "po-1", po_number: "PO-001", vendor_id: "vendor-a", currency: "INR",
            notes: "Payment terms: 30 days", approved_at: "2026-09-25", expected_delivery_date: null }],
          error: null,
          }) };
          return query;
        },
        order: () => {
          const actor = state.actor;
          if (table === "payment_milestones") state.reads.push(actor);
          if (table === "supplier_ncrs") return {
            order: () => ({
              eq: (column: string, id: string) => {
                state.receiptReads.push([column, id]);
                return { range: (from: number) => ({ abortSignal: async () => ({
                  count: 2, error: null, data: [from === 0
                    ? { id, grn_id: id, receipt: { grn_number: id } }
                    : { id: id + "-second", grn_id: id, receipt: { grn_number: id }, root_cause: "Damage", corrective_action: "Repack" }],
                }) }) };
              },
            }),
          };
          const query = {
            order: () => query, range: () => query, eq: () => query,
            abortSignal: async () => ({
            count: 1,
            data: [
              {
                id: actor,
                status: state.milestoneStatus, approved_by:"manager", approved_at:"2026-09-26",
                milestone_type:
                  actor === "finance-a" ? "First account milestone" : "Second account milestone",
              },
            ],
            error: null,
          }) };
          return query;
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
  vi.mocked(savePhase6Record).mockReset();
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
  expect((markPaid as HTMLButtonElement).disabled).toBe(true);
  if (status === "APPROVED") fireEvent.change(screen.getByLabelText(/UTR or payment reference/),{target:{value:"UTR-1"}});
  expect((markPaid as HTMLButtonElement).disabled).toBe(disabled);
});

it("clears amount and due date when the standalone vendor changes", async () => {
  state.canEdit = true;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OperationalListPage config={{
        ...config,
        inputs: [
          { key: "vendor_id", label: "Vendor" },
          { key: "milestone_type", label: "Milestone type" },
          { key: "amount", label: "Amount", type: "number" },
          { key: "due_date", label: "Due date", type: "date" },
        ],
      }} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /new/i }));
  await screen.findByRole("option", { name: "Vendor A" });
  const vendor = screen.getByLabelText("Vendor");
  const amount = screen.getByLabelText("Amount") as HTMLInputElement;
  const dueDate = screen.getByLabelText("Due date") as HTMLInputElement;
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  fireEvent.change(vendor, { target: { value: "vendor-a" } });
  fireEvent.change(screen.getByLabelText("Milestone type"), { target: { value: "Advance" } });
  fireEvent.change(amount, { target: { value: "100" } });
  fireEvent.change(dueDate, { target: { value: "2026-10-01" } });
  expect(save.disabled).toBe(false);

  fireEvent.change(vendor, { target: { value: "vendor-b" } });
  expect(amount.value).toBe("");
  expect(dueDate.value).toBe("");
  expect(save.disabled).toBe(true);
});
it("pins a new milestone to the purchase order opened from Procurement", async () => {
  state.canEdit = true;
  vi.mocked(savePhase6Record).mockResolvedValue({ id: "milestone-1" });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OperationalListPage purchaseOrderId="po-1" config={{
        ...config,
        inputs: [
          { key: "vendor_id", label: "Vendor" },
          { key: "po_id", label: "Purchase order" },
          { key: "milestone_type", label: "Milestone type" },
          { key: "amount", label: "Amount", type: "number" },
        ],
      }} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /new/i }));
  expect(await screen.findByText("Approved PO notes and terms")).toBeTruthy();
  expect((screen.getByRole("combobox", { name: "Purchase order" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Milestone type"), { target: { value: "Advance" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(savePhase6Record).toHaveBeenCalledExactlyOnceWith({
    data: { table: "payment_milestones", payload: expect.objectContaining({ po_id: "po-1", amount: 100 }) },
  }));
});
it("queries supplier NCRs by receipt and refreshes when the receipt changes", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const ncrConfig: OperationalConfig = {
    ...config, table: "supplier_ncrs", columns: [{ key: "grn_number", label: "Source GRN" }],
  };
  const page = (receiptId: string) => (
    <QueryClientProvider client={client}>
      <OperationalListPage config={ncrConfig} receiptId={receiptId} />
    </QueryClientProvider>
  );
  state.receiptReads.length = 0;
  const view = render(page("GRN-A"));
  await waitFor(() => expect(state.receiptReads).toEqual([["grn_id", "GRN-A"], ["grn_id", "GRN-A"]]));
  const filter = await screen.findByLabelText("Supplier follow-up");
  await screen.findByText("Awaiting response details (1)");
  expect(screen.getByText("Awaiting QA verification")).toBeTruthy();
  fireEvent.change(filter, { target: { value: "Awaiting response details" } });
  expect(screen.queryByText("Awaiting QA verification")).toBeNull();
  expect(screen.getByText("Awaiting response details")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "QA verification (1)" }));
  expect(screen.queryByText("Awaiting response details")).toBeNull();
  expect(screen.getByText("Awaiting QA verification")).toBeTruthy();
  view.rerender(page("GRN-B"));
  await screen.findByText("Awaiting response details");
  await waitFor(() => expect(state.receiptReads).toEqual([["grn_id", "GRN-A"], ["grn_id", "GRN-A"], ["grn_id", "GRN-B"], ["grn_id", "GRN-B"]]));
});

it("filters the register and restores the original selection",async()=>{
  state.milestoneStatus="APPROVED";
  render(<QueryClientProvider client={new QueryClient()}>
    <OperationalListPage config={config}/>
  </QueryClientProvider>);
  await screen.findByText("First account milestone");
  fireEvent.click(screen.getByRole("button",{name:/Approved overdue/}));
  expect(screen.queryByText("First account milestone")).toBeNull();
  expect(screen.getByText("No matching milestones")).toBeTruthy();
  fireEvent.click(screen.getByText("Clear schedule filter"));
  expect(screen.getByText("First account milestone")).toBeTruthy();
});

it("applies a dashboard schedule on entry and restores all rows when navigation clears it", async () => {
  state.milestoneStatus = "APPROVED";
  const client = new QueryClient();
  const choose = vi.fn();
  const page = (value: string) => <QueryClientProvider client={client}>
    <OperationalListPage config={config} scheduleFilter={{ value, choose }} />
  </QueryClientProvider>;
  const view = render(page("Blocked"));
  await screen.findByText("No matching milestones");
  expect(screen.queryByText("First account milestone")).toBeNull();
  fireEvent.click(screen.getByText("Clear schedule filter"));
  expect(choose).toHaveBeenCalledWith("");
  view.rerender(page(""));
  await screen.findByText("First account milestone");
});
