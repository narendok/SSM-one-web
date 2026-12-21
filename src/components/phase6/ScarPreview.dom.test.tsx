/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ScarPreview } from "./ScarPreview";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => {
    const query = { eq: () => query, maybeSingle: read };
    return query;
  } }) },
}));
afterEach(() => { cleanup(); read.mockReset(); });

function draft() {
  return {
    supplier: { name: "Supplier A" }, ncr_number: "NCR-1", issue_summary: "Cracked casing",
    receipt: { grn_number: "GRN-2", po_id: "p", po: { vendor_id: "v", po_number: "PO-3" } },
    inspection: { status: "REJECTED", grn_id: "g", vendor_id: "v", item: {
      grn_id: "g", component_id: "c", component: { part_number: "IC-4" },
      line: { po_id: "p", component_id: "c" },
    } },
  };
}
function preview(data: unknown) {
  read.mockResolvedValue({ data });
  render(<QueryClientProvider client={new QueryClient()}>
    <ScarPreview actorId="qa" id="n" grn="g" inspection="i" vendor="v" />
  </QueryClientProvider>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Preview SCAR"));
}
it("prefills the cover from the rejected receipt and its matching order", async () => {
  preview(draft());
  for (const text of ["Supplier A","PO-3","IC-4","Cracked casing","GRN-2","NCR-1"])
    expect(await screen.findByText(text)).toBeTruthy();
});
it.each(["status","supplier","receipt","order","part","hidden"])("withholds a draft on %s conflict", async key => {
  const data = draft();
  if (key === "status") data.inspection.status = "HOLD";
  if (key === "supplier") data.receipt.po.vendor_id = "other";
  if (key === "receipt") data.inspection.item.grn_id = "other";
  if (key === "order") data.inspection.item.line.po_id = "other";
  if (key === "part") data.inspection.item.line.component_id = "other";
  preview(key === "hidden" ? null : data);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Cracked casing")).toBeNull();
});
