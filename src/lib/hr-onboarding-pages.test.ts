import { expect, it, vi } from "vitest";
import { fetchEmployeeOnboardingOverview, fetchOnboardingOverview } from "./hr";

const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

function pages(secondCount = 2) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn(async (start: number) => ({
      data: [{ id: String(start), items: [{ sort_order: 2 }, { sort_order: 1 }] }],
      count: start ? secondCount : 2,
      error: null,
    })),
  };
  from.mockReturnValue(query);
  return query;
}

it("continues capped active plan pages and orders steps", async () => {
  const q = pages();
  const rows = await fetchOnboardingOverview();
  expect(rows.map(row => row.id)).toEqual(["0", "1"]);
  expect(rows[1].items?.[0].sort_order).toBe(1);
  expect(q.eq).toHaveBeenCalledWith("is_active", true);
  expect(q.order).toHaveBeenCalledWith("id");
  expect(q.range).toHaveBeenLastCalledWith(1, 250);
});

it("reads all employee pages and rejects changed counts without partial results", async () => {
  pages();
  expect(await fetchEmployeeOnboardingOverview()).toHaveLength(2);
  const q = pages(3);
  await expect(fetchEmployeeOnboardingOverview("employee-plan")).rejects.toThrow(/Incomplete/);
  expect(q.eq).toHaveBeenCalledWith("id", "employee-plan");
  expect(q.eq).toHaveBeenCalledTimes(2);
});
