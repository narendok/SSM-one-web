/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { CreatePODialog } from "./CreatePODialog";

vi.mock("@/lib/procurement", () => ({
  fetchVendors: vi.fn().mockResolvedValue([
    { id: "a", name: "Supplier A", is_active: true, payment_terms: "30 days" },
    { id: "b", name: "Supplier B", is_active: true, payment_terms: "Full advance" },
  ]),
  fetchSearchableParts: vi.fn().mockResolvedValue([]),
  createPurchaseOrder: vi.fn(),
  upsertVendor: vi.fn(),
  GST_RATE: 0.18,
  inr: String,
}));

const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
beforeAll(() => { HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterAll(() => { HTMLElement.prototype.scrollIntoView = originalScrollIntoView; });
afterEach(cleanup);

it("discards the prior supplier's payment suggestion while retaining delivery notes", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CreatePODialog open onOpenChange={() => undefined} />
    </QueryClientProvider>,
  );
  const notes = screen.getByPlaceholderText("Delivery instructions, quotation reference…");
  fireEvent.change(notes, { target: { value: "Deliver to receiving bay" } });
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: "Supplier A" }));
  fireEvent.click(screen.getByRole("button", { name: "Use current vendor terms" }));
  expect(screen.getByDisplayValue("30 days")).toBeTruthy();

  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: "Supplier B" }));
  expect(screen.queryByLabelText("Payment terms for this order")).toBeNull();
  expect(screen.getByDisplayValue("Deliver to receiving bay")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Use current vendor terms" }));
  expect(screen.getByDisplayValue("Full advance")).toBeTruthy();
});
