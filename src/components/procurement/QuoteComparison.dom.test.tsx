/** @vitest-environment jsdom */
import { render, screen, within, cleanup } from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { QuoteComparison, subtotal, type Offer } from "./QuoteComparison";
afterEach(cleanup);
const rfq = {
  id: "r",
  rfq_number: "RFQ-10",
  vendors: [
    { vendor_id: "a", vendor: { name: "A" } },
    { vendor_id: "b", vendor: { name: "B" } },
    { vendor_id: "c", vendor: { name: "C" } },
  ],
};
const line = {
  quantity: 2,
  unit_price: 11.25,
  description: "Motor",
  mpn: "M1",
  moq: 5,
  lead_time_days: null,
};
const quote: Offer = {
  id: "1",
  quotation_number: "Q1",
  rfq_id: "r",
  vendor_id: "a",
  vendor: { name: "A" },
  rfq,
  lead_time_days: 4,
  payment_terms: "Net 30",
  quoted_at: null,
  valid_until: "2027-01-01",
  status: "NEEDS_REVIEW",
  currency: "INR",
  source_file_path: "private/key",
  items: [line],
};
it("matches exact part numbers within the RFQ and keeps currencies and evidence distinct", () => {
  render(
    <QuoteComparison
      rfq={rfq}
      onClose={() => {}}
      quotes={[
        quote,
        {
          ...quote,
          id: "2",
          vendor: { name: "B" },
          vendor_id: "b",
          quotation_number: "Q2",
          source_file_path: null,
          currency: "USD",
          items: [{ ...line, unit_price: 2, lead_time_days: 0 }],
        },
        { ...quote, id: "3", quotation_number: "Other", rfq_id: "other" },
      ]}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain("Mixed currencies");
  expect(screen.getByText("No visible quote from C")).toBeTruthy();
  expect(screen.queryByText(/Other|private\/key/)).toBeNull();
  expect(screen.getByText("File linked")).toBeTruthy();
  expect(screen.getByText("No file linked")).toBeTruthy();
  expect(screen.getByText("INR 22.50")).toBeTruthy();
  expect(screen.getByText("USD 4.00")).toBeTruthy();
  const row = within(screen.getByText("M1").closest("tr")!);
  expect(row.getByText("MOQ 5 · 4 days")).toBeTruthy();
  expect(row.getByText("MOQ 5 · 0 days")).toBeTruthy();
});
it("preserves repeated offers and does not merge description-only lines", () => {
  const offer = { ...quote, items: [line, line, { ...line, mpn: null, description: "No code" }] };
  render(<QuoteComparison rfq={rfq} quotes={[offer, { ...offer, id: "2" }]} onClose={() => {}} />);
  expect(screen.getAllByText("No code")).toHaveLength(2);
  expect(within(screen.getByText("M1").closest("tr")!).getAllByText("2 × INR 11.25")).toHaveLength(
    4,
  );
});
it("does not invent zero prices for missing lines", () => {
  expect(subtotal({ ...quote, items: [] })).toBe("Unavailable");
  expect(subtotal({ ...quote, items: [{ ...line, unit_price: 0 }] })).toBe("INR 0.00");
  render(<QuoteComparison rfq={rfq} quotes={[]} onClose={() => {}} />);
  expect(screen.getByText(/No quotations available/)).toBeTruthy();
});
