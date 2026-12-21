/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InspectionNcr } from "./InspectionNcr";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: read }) }) },
}));
const item = { id: "i", grn_id: "g", vendor_id: "v" };
const row = { ...item, id: "n", ncr_number: "NCR-1", inspection_id: item.id };
afterEach(() => { cleanup(); read.mockReset(); });
function show(data: unknown, error: unknown = null) {
  read.mockReturnValue({ limit: async () => ({ data, error }) });
  render(<QueryClientProvider client={new QueryClient()}>
    <InspectionNcr actorId="qa" item={item} />
  </QueryClientProvider>);
}
it("rechecks an absent NCR without repeating the inspection decision", async () => {
  show([]);
  await screen.findByText(/No linked NCR/);
  read.mockReturnValue({ limit: async () => ({ data: [row] }) });
  fireEvent.click(screen.getByText("Recheck NCR"));
  await screen.findByText("NCR-1");
  expect(screen.getByText("Preview SCAR")).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledWith("inspection_id", item.id);
});
it.each(["grn_id","vendor_id","inspection_id"])("rejects a mismatched %s", async key => {
  show([{ ...row, [key]: "other" }]);
  await screen.findByText(/source mismatch/);
  expect(screen.queryByText("Preview SCAR")).toBeNull();
});
it("does not choose between multiple NCRs", async () => {
  show([row, { ...row, id: "other" }]);
  await screen.findByText(/Multiple NCRs/);
  expect(screen.queryByText("Preview SCAR")).toBeNull();
});
it("does not present a failed read as missing data", async () => {
  show(null, { code: "42501" });
  await screen.findByText(/Could not check/);
  expect(screen.queryByText(/No linked/)).toBeNull();
});
