import { expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { lotStockBucket } from "./inventory";

it.each([
  ["AVAILABLE", "released"],
  ["QUALITY_HOLD", "held"],
  ["HOLD", "held"],
  ["REJECTED", "rejected"],
  ["QUARANTINED", "rejected"],
  ["UNKNOWN", "held"],
  [null, "held"],
])("classifies lot quality status %s as %s", (status, bucket) => {
  expect(lotStockBucket(status)).toBe(bucket);
});

import { loadLotTotals, matchesLotFilter } from "./inventory-lot-totals";

it("does not infer release from physical inventory or missing lot evidence", () => {
  expect(matchesLotFilter("all")).toBe(true);
  expect(matchesLotFilter("released_only")).toBe(false);
});

it("keeps release, hold and quarantine separate across capped pages", async () => {
  const statuses = ["AVAILABLE", "QUALITY_HOLD", "QUARANTINED", null];
  const totals = await loadLotTotals(async start => ({
    data: [{ id: String(start), component_id: "p", quality_status: statuses[start], quantity_available: start + 1 }],
    count: 4, error: null,
  }));
  expect(totals.get("p")).toEqual({ released: 1, held: 6, rejected: 3 });
  expect(matchesLotFilter("released_only", totals.get("p"))).toBe(true);
  expect(matchesLotFilter("quality_hold", totals.get("p"))).toBe(true);
  expect(matchesLotFilter("quarantined", totals.get("p"))).toBe(true);
});

it("rejects repeated or missing lot pages instead of publishing partial QC counts", async () => {
  const row = { id: "a", component_id: "p", quality_status: "AVAILABLE", quantity_available: 4 };
  for (const next of [[], [row]]) {
    await expect(loadLotTotals(async start => ({ count: 2, data: start ? next : [row], error: null }))).rejects.toThrow();
  }
});
