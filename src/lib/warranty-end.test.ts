import { expect, it } from "vitest";
import { warrantyEnd } from "./warranty-end";

it("clamps calendar months and accounts for leap years", () => {
  expect(warrantyEnd("2024-01-31", "1", "months", "through")).toBe("2024-02-29");
  expect(warrantyEnd("2024-02-29", "12", "months", "before")).toBe("2025-02-27");
});
it("uses the UTC dispatch day and explicit end convention", () => {
  expect(warrantyEnd("2026-01-01T01:00:00+05:30", "1", "days", "before")).toBe("2025-12-31");
  expect(warrantyEnd("2026-01-01", "30", "days", "through")).toBe("2026-01-31");
});
it.each(["", "-3", "0", "1.1", "1e3", "999999999999"])("rejects invalid duration %s", value => {
  expect(warrantyEnd("2026-01-01", value, "months", "through")).toBeNull();
});
