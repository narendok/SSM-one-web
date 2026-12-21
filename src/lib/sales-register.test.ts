import { expect, it, vi } from "vitest";
import { readSalesRegister } from "./sales-register";

it("keeps all visible Sales records when the server caps the page size", async () => {
  const rows = Array.from({ length: 1003 }, (_, i) => ({ id: String(i), requirement_summary: "Pilot " + i }));
  const page = vi.fn(async (start: number, end: number) => ({
    count: rows.length, data: rows.slice(start, Math.min(end + 1, start + 100)), error: null,
  }));
  expect((await readSalesRegister(page)).data).toEqual(rows);
  expect(page).toHaveBeenLastCalledWith(1000, 1249);
});

it("accepts a genuinely empty register", async () => {
  expect(await readSalesRegister(async () => ({ count: 0, data: [], error: null }))).toEqual({ data: [] });
});

it.each([
  { count: 2, data: [{ id: "a" }], error: null },
  { count: 3, data: [{ id: "b" }], error: null },
  { count: 2, data: [], error: null },
  { count: null, data: null, error: "unavailable" },
  { count: null, data: [{ id: "b" }], error: null },
])("rejects partial or inconsistent responses %#", async last => {
  await expect(readSalesRegister(async start => start ? last : {
    count: 2, data: [{ id: "a" }], error: null,
  })).rejects.toThrow(/Sales register/);
});
