/** @vitest-environment jsdom */
import { afterEach, expect, vi, it } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QuoteDecision } from "./QuoteDecision";
import type { Offer } from "./QuoteComparison";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => {
  cleanup();
  rpc.mockReset();
});
function setup(allowed: string | null) {
  rpc.mockResolvedValueOnce({
    data: {
      stage: "FIN",
      vendor: "v",
      rfq: "r",
      revision: 2,
      currency: "INR",
      terms: "Net 30",
      validity: null,
      subtotal: 20,
      allowed,
      previous: "checked",
      recommendation: "best fit",
      version: "v1",
      event: 2,
    },
  });
  const quote = {
    id: "q",
    vendor_id: "v",
    rfq_id: "r",
    quotation_number: "Q100",
    vendor: { name: "Supplier" },
  } as Offer;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QuoteDecision actorId="fin" quote={quote} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Review selection"));
}
it("shows the recommendation without approval controls to a non-lead", async () => {
  setup(null);
  await screen.findByText("Awaiting an authorized reviewer.");
  expect(screen.getByText(/Line subtotal INR 20/)).toBeTruthy();
  expect(screen.getByText(/best fit/)).toBeTruthy();
  expect(screen.queryByText("Approve")).toBeNull();
});
it("binds the Finance decision to the viewed revision and requires a reason", async () => {
  setup("FIN");
  const button = (await screen.findByText("Approve")) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Decision reason"), { target: { value: "  Terms OK " } });
  rpc.mockResolvedValueOnce({ data: { quote: "other", saved: "FIN" } });
  fireEvent.click(button);
  await screen.findByText(/Decision not verified/);
  expect(rpc).toHaveBeenLastCalledWith("supplier_quote_review", {
    p_id: "q",
    p_action: "FIN",
    p_version: "v1",
    p_expected: 2,
    p_reason: "Terms OK",
  });
  expect(button.disabled).toBe(true);
});
