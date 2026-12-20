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
