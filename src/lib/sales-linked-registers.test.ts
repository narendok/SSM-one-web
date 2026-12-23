import { describe, expect, it, vi } from "vitest";
import { fetchSalesOverview } from "./sales";

const tickets = vi.hoisted(() => ({ failed:false, status:vi.fn() }));
const legacy = vi.hoisted(() => ({ current: false }));
const demo = vi.hoisted(() => vi.fn<() => false | { user: { id: string } }>(() => false));
vi.mock("./demo-auth", () => ({ getStoredTestSession: demo }));

const { failReview } = vi.hoisted(() => ({ failReview: { current: false } }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(table: string) {
      if (demo()) throw new Error("Demo requested a live register");
      const orders: string[] = [];
      let exact = false, pins = false;
      return {
        select(_fields: string, options?: { count: string }) { pins = _fields.includes("source_revision_id"); exact = options?.count === "exact"; return this; },
        in(field:string, values:string[]) { tickets.status(field,values); return this; },
        order(key: string) { orders.push(key); return this; },
        eq() { return this; }, neq() { return this; }, is() { return this; },
        not() { return this; }, limit() { return this; },
        data: [],
        async range(start: number) {
          expect(exact).toBe(true);
          expect(orders.at(-1)).toBe("id");
          if (table === "customer_complaints") {
            if (start && tickets.failed) return {data:null,count:null,error:"Unavailable"};
            return {data:[{id:"ticket-" + start,status:"OPEN"}], count:14,error:null};
          }
          if (pins && legacy.current) return { error: { code: "42703", message: "source_revision_id missing" } };
          if (failReview.current && start && table === "requirement_feasibility_reviews") {
            return { data: null, count: null, error: "review page unavailable" };
          }
          return { data: [{
            ...(pins ? { source_revision_id: "rev", source_revision_number: 2, master_specification_version_id:"v3", master_specification_version_number:3 } : {}), id: table + start, requirement_id: "customer_requirements" + start,
            opportunity_id: "sales_opportunities" + start, baseline_id: "requirement_baselines" + start,
            department_id: "mechanical", status: "pending",
          }], count: 2, error: null };
        },
      };
    },
  },
}));

describe("Sales overview linked records", () => {
  it("opens the demo overview without database calls and isolates draft edits across sessions", async () => {
    demo.mockReturnValue({ user: { id: "user-demo" } });
    try {
      const first = await fetchSalesOverview();
      expect(first.customers).toHaveLength(10);
      expect(first.opportunities.length).toBeGreaterThanOrEqual(8);
      expect(first.portalAccess).toEqual([]);
      first.customers[0].legal_name = "Temporary edit";
      expect((await fetchSalesOverview()).customers[0].legal_name).not.toBe("Temporary edit");
    } finally {
      demo.mockReturnValue(false);
    }
  });

  it("counts accessible active tickets beyond twelve and hides incomplete totals", async () => {
    expect((await fetchSalesOverview()).supportTickets).toHaveLength(14);
    expect(tickets.status).toHaveBeenCalledWith("status", ["OPEN","INVESTIGATING","PENDING_CUSTOMER"]);
    tickets.failed = true;
    try {
      const overview = await fetchSalesOverview();
      expect(overview.supportTickets).toBeNull();
      expect(overview.customers.length).toBeGreaterThan(0);
    } finally { tickets.failed = false; }
  });

  it("keeps older department assignments and downstream records alongside the demo data", async () => {
    const sales = await fetchSalesOverview();
    expect(sales.customers.some(row => row.customer_code === "CUST-TATA-CV")).toBe(true);
    for (const [rows, table] of [
      [sales.customers, "customers"],
      [sales.contacts, "customer_contacts"],
      [sales.requirements, "customer_requirements"],
      [sales.feasibilityReviews, "requirement_feasibility_reviews"],
      [sales.masterSpecifications, "master_specifications"],
      [sales.commercialRecords, "sales_commercial_records"],
      [sales.baselines, "requirement_baselines"],
      [sales.handoverProjects ?? [], "projects"],
      [sales.handovers, "sales_project_handovers"],
    ] as const) {
      expect(rows.some(row => row.id === table + "1")).toBe(true);
    }
  });

  it("keeps revision hints separate from approval evidence and supports legacy schemas", async () => {
    const sales = await fetchSalesOverview();
    const id = "requirement_feasibility_reviews1";
    expect(sales.enquiryReviews?.find(r => r.id === id)?.source_revision_number).toBe(2);
    expect(sales.enquiryReviews?.find(r => r.id === id)?.master_specification_version_id).toBe("v3");
    expect(sales.feasibilityReviews.find(r => r.id === id)?.master_specification_version_id).toBeNull();
    expect(sales.feasibilityReviews.find(r => r.id === id)?.source_revision_number).toBeNull();
    legacy.current = true;
    try {
      const older = await fetchSalesOverview();
      expect(older.enquiryReviews?.find(r => r.id === id)).toMatchObject({ id });
      expect(older.enquiryReviews?.find(r => r.id === id)?.source_revision_id).toBeNull();
    } finally { legacy.current = false; }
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
