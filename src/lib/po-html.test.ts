import { expect, it, vi } from "vitest";
import { renderPoHtml } from "./po-html";
import type { PurchaseOrder } from "./procurement";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

it("renders saved order terms and currency independently of the current vendor default", () => {
  const order = {
    po_number: "PO-2026-001",
    created_at: "2026-09-24T00:00:00Z",
    currency: "USD",
    tax_amount: 0,
    total_amount: 125,
    notes: "Payment terms: Net 15 on acceptance",
    vendor: { name: "Supplier", payment_terms: "Current vendor default: Full advance" },
  } as PurchaseOrder;

  const html = renderPoHtml(order);
  expect(html).toContain("Payment terms: Net 15 on acceptance");
  expect(html).toMatch(/USD\s*125\.00/);
  expect(html).not.toContain("Full advance");
});
