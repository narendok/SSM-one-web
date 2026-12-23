/** @vitest-environment jsdom */
import { vi, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { QuoteOrder } from "./QuoteOrder";
import type { Offer } from "./QuoteComparison";
const m = vi.hoisted(() => ({ rpc: vi.fn(), single: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: m.rpc,
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      single: m.single,
    }),
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, search }: { children: React.ReactNode; search: { order: string } }) => (
    <a href={search.order}>{children}</a>
  ),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it.each(["ok", "wrong vendor", "inactive backend"])(
  "verifies saved order before linking %s",
  async (scenario) => {
    const id = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
    const quote = {
      id: "q",
      vendor_id: "v",
      currency: "INR",
      items: [{ quantity: 2, unit_price: 10 }],
    } as Offer;
    m.rpc.mockResolvedValue(
      scenario === "inactive backend" ? { error: { code: "PGRST202" } } : { data: id },
    );
    m.single.mockResolvedValue({
      data: {
        id,
        po_number: "PO-1",
        vendor_id: scenario === "ok" ? "v" : "other",
        currency: "INR",
        original_delivery_date: "2030-02-01",
        tax_amount: 0,
        status: "DRAFT",
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <QuoteOrder quote={quote} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Draft PO"));
    const button = screen.getByText("Create draft") as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText("Expected delivery"), {
      target: { value: "2030-02-01" },
    });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Tax amount/), { target: { value: "0" } });
    fireEvent.click(button);
    if (scenario === "ok") expect((await screen.findByRole("link")).getAttribute("href")).toBe(id);
    else await screen.findByRole("alert");
    expect(m.rpc).toHaveBeenCalledWith("draft_supplier_order", {
      p_quote: "q",
      p_due: "2030-02-01",
      p_tax: 0,
    });
  },
);
