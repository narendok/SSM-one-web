import { afterEach, expect, it, vi } from "vitest";
import { completeDispatchUnits } from "./dispatch-units";

const mocks = vi.hoisted(() => ({ range: vi.fn(), eq: vi.fn(), select: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string, options: unknown) => {
        mocks.select(table, columns, options);
        return {
          eq: (...args: unknown[]) => {
            mocks.eq(...args);
            return { order: () => ({ range: mocks.range }) };
          },
        };
      },
    }),
  },
}));
afterEach(() => vi.resetAllMocks());
const line = (n: number) => ({
  id: "line-" + n,
  production_unit_id: "unit-" + n,
  unit: { serial_number: "SN-" + n },
  shipped_hw_revision: "B",
});
const dispatch = { id: "dispatch", unit_count: [{ count: 2 }], units: [line(0)] };

it("recovers a capped embedded list by dispatch without losing the last build snapshot", async () => {
  mocks.range.mockImplementation((start: number) => ({
    data: [line(start)],
    error: null,
    count: 2,
  }));
  const result = await completeDispatchUnits([dispatch], true);
  expect(result[0].units).toEqual([line(0), line(1)]);
  expect(mocks.eq).toHaveBeenCalledWith("dispatch_id", "dispatch");
  expect(mocks.range.mock.calls).toEqual([
    [0, 249],
    [1, 250],
  ]);
  expect(mocks.select).toHaveBeenCalledWith(
    "production_dispatch_units",
    expect.stringContaining("shipped_hw_revision"),
    { count: "exact" },
  );
});

it("avoids additional reads for complete units and refuses duplicates", async () => {
  const full = { ...dispatch, units: [line(0), line(1)] };
  expect(await completeDispatchUnits([full], false)).toEqual([full]);
  await expect(
    completeDispatchUnits([{ ...full, units: [line(0), line(0)] }], false),
  ).rejects.toThrow(/Inconsistent/);
  expect(mocks.range).not.toHaveBeenCalled();
});

it("rejects a changed shipment instead of reporting incomplete units as verified", async () => {
  mocks.range.mockResolvedValue({ data: [line(0)], count: 1, error: null });
  await expect(completeDispatchUnits([dispatch], false)).rejects.toThrow(/Dispatch changed/);
  expect(mocks.select.mock.calls[0][1]).not.toContain("shipped_hw_revision");
});
