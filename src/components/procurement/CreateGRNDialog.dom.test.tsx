/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreateGRNDialog } from "./CreateGRNDialog";

const { createGrn, link } = vi.hoisted(() => ({ createGrn: vi.fn(), link: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "buyer" } }) }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/PermissionGate", () => ({ usePermission: () => false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ order: async () => ({ data: [] }) }) }) },
}));
vi.mock("@/lib/procurement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/procurement")>()),
  fetchSearchableParts: async () => [],
  createGrn,
  quickCreateComponentForPoItem: link,
}));

afterEach(cleanup);

it("replays the exact original receipt after the PO becomes fully received", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const order = {
    id: "order-one",
    status: "SENT",
    po_number: "PO-01",
    items: [
      {
        id: "line-one",
        mpn: "PART-1",
        component_id: "part",
        quantity_ordered: 5,
        quantity_received: 0,
      },
    ],
  };
  const onCreated = vi.fn();
  client.setQueryData(["purchase_orders", "buyer"], [order]);
  createGrn.mockRejectedValueOnce(new Error("Response lost")).mockResolvedValueOnce({
    grn_id: "receipt-one",
    grn_number: "GRN-01",
    total_quantity: 5,
    total_rejected: 0,
  });

  render(
    <QueryClientProvider client={client}>
      <CreateGRNDialog open poId={order.id} onOpenChange={vi.fn()} onCreated={onCreated} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "INV-01" } });
  fireEvent.change(screen.getByPlaceholderText("5"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Post GRN for quality review" }));
  expect(createGrn).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("Enter storage location"), {
    target: { value: "  Rack A2  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Post GRN for quality review" }));
  await screen.findByRole("button", { name: "Retry original receipt" });

  await act(async () => {
    client.setQueryData(["purchase_orders", "buyer"], [{ ...order, status: "RECEIVED" }]);
  });
  fireEvent.click(screen.getByRole("button", { name: "Retry original receipt" }));
  await waitFor(() =>
    expect(onCreated).toHaveBeenCalledWith({ id: "receipt-one", number: "GRN-01" }),
  );
  expect(createGrn).toHaveBeenCalledTimes(2);
  expect(createGrn.mock.calls[1]).toEqual(createGrn.mock.calls[0]);
  expect(createGrn.mock.calls[0][0]).toMatchObject({
    po_id: "order-one",
    vendor_invoice_number: "INV-01",
    idempotency_key: expect.any(String),
    storage_notes: null,
    items: [{ po_item_id: "line-one", quantity: 5, location_label: "Rack A2" }],
  });
});
it("requires an explicit exact MPN choice and reuses the selected component", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(
    ["purchase_orders", "buyer"],
    [
      {
        id: "order",
        status: "SENT",
        po_number: "PO1",
        items: [{ id: "line", mpn: "A1", quantity_ordered: 1, quantity_received: 0 }],
      },
    ],
  );
  client.setQueryData(
    ["procurement_parts", "buyer"],
    [
      { id: "part", part_number: "A1", name: "Motor" },
      { id: "other", part_number: "A10", name: "Other" },
    ],
  );
  render(
    <QueryClientProvider client={client}>
      <CreateGRNDialog open poId="order" onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Add part"));
  const select = (await screen.findByLabelText("Matching inventory part")) as HTMLSelectElement;
  expect(select.options.length).toBe(2);
  const confirm = screen.getByText("Link existing part") as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(select, { target: { value: "part" } });
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(link).toHaveBeenCalledWith(
      expect.objectContaining({ existingId: "part", po_item_id: "line" }),
    ),
  );
});
