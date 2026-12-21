import { describe, expect, it, vi } from "vitest";
import { fetchSalesOverview } from "./sales";

const { failReview } = vi.hoisted(() => ({ failReview: { current: false } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(table: string) {
      const orders: string[] = [];
      let exact = false;
      return {
        select(_fields: string, options?: { count: string }) { exact = options?.count === "exact"; return this; },
        order(key: string) { orders.push(key); return this; },
        eq() { return this; }, neq() { return this; }, is() { return this; },
        not() { return this; }, limit() { return this; },
        data: [],
        async range(start: number) {
          expect(exact).toBe(true);
          expect(orders.at(-1)).toBe("id");
          if (failReview.current && start && table === "requirement_feasibility_reviews") {
            return { data: null, count: null, error: "review page unavailable" };
          }
          return { data: [{
            id: table + start, requirement_id: "customer_requirements" + start,
            opportunity_id: "sales_opportunities" + start, baseline_id: "requirement_baselines" + start,
            department_id: "mechanical", status: "pending",
          }], count: 2, error: null };
        },
      };
    },
  },
}));

describe("Sales overview linked records", () => {
  it("keeps older department assignments and downstream records alongside the demo data", async () => {
    const sales = await fetchSalesOverview();
    expect(sales.customers.some(row => row.customer_code === "CUST-TATA-CV")).toBe(true);
    for (const [rows, table] of [
      [sales.requirements, "customer_requirements"],
      [sales.feasibilityReviews, "requirement_feasibility_reviews"],
      [sales.masterSpecifications, "master_specifications"],
      [sales.commercialRecords, "sales_commercial_records"],
      [sales.baselines, "requirement_baselines"],
      [sales.handovers, "sales_project_handovers"],
    ] as const) {
      expect(rows.some(row => row.id === table + "1")).toBe(true);
    }
  });

  it("does not present a missing review page as unassigned work", async () => {
    failReview.current = true;
    try {
      await expect(fetchSalesOverview()).rejects.toThrow(/Incomplete Sales register/);
    } finally {
      failReview.current = false;
    }
  });
});
