import { expect, it } from "vitest";
import { financialYearRange } from "./financial-year";
it("calculates inclusive fiscal years across the boundary", () => {
  expect(financialYearRange(4, 0, new Date(2026, 2, 31))).toEqual({from:"2025-04-01",through:"2026-03-31"});
  expect(financialYearRange(4, -1, new Date(2026, 3, 1))).toEqual({from:"2025-04-01",through:"2026-03-31"});
  expect(financialYearRange(3, 0, new Date(2023, 2, 1))).toEqual({from:"2023-03-01",through:"2024-02-29"});
  expect(() => financialYearRange(0)).toThrow();
});
