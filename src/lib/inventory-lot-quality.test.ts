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

import { issueLimit } from "./inventory-lot-totals";

it("caps issue by same-bin available lots and remaining physical stock across pages", async () => {
  const rows = [
    ["a", "AVAILABLE", 8], ["b", "AVAILABLE", 20], ["a", "HOLD", 3],
    ["a", "REJECTED", 2], ["a", "UNKNOWN", 1],
  ] as const;
  const lots = await loadLotTotals(async index => {
    const [location_id, quality_status, quantity_available] = rows[index];
    return { count: rows.length, error: null, data: [
      { id: String(index), component_id: "p", location_id, quality_status, quantity_available },
    ] };
  }, true);
  expect(issueLimit(lots, "p", "a", 10)).toBe(4);
  expect(issueLimit(lots, "p", "a", 100)).toBe(8);
  expect(issueLimit(lots, "p", "b", 12)).toBe(12);
  expect(issueLimit(lots, "p", "c", 100)).toBe(0);
  expect(issueLimit(lots, "other", "a", 100)).toBe(0);
  lots.set("p::unknown", { released: 0, held: 1, rejected: 0 });
  expect(issueLimit(lots, "p", "a", 100)).toBe(0);
});
