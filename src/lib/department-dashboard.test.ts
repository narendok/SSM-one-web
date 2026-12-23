import { parseComplaintQueue } from "./service-complaint";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { departmentQuickView, departmentTaskFocus, fetchDepartmentDashboard } from "./department-dashboard";
import type { ProjectTask } from "./tasks";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("./tasks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tasks")>()),
  fetchTasks: vi.fn().mockResolvedValue([]),
}));

describe("department dashboard readback", () => {
  beforeEach(() => from.mockReset());

  it("links the exact active complaint count to the corresponding register filter", async () => {
    const overdue = vi.fn().mockResolvedValue({count: 2, error: null});
    const response = vi.fn().mockResolvedValue({count: 3, error: null});
    const missing = vi.fn().mockReturnValue({lt: response});
    const statuses = vi.fn().mockReturnValue({ count: 7, error: null, lt: overdue, or: missing });
    from.mockImplementation((table) => ({
      select: () => ({
        eq: async () => ({ data: [] }),
        in: table === "customer_complaints" ? statuses : async () => ({ count: 0 }),
      }),
    }));
    const dashboard = await fetchDepartmentDashboard("operations");
    const metric = dashboard.metrics.find((item) => item.complaintQueue);
    expect(metric?.value).toBe(7);
    expect(missing).toHaveBeenCalledWith('customer_visible_update.is.null,customer_visible_update.eq.""');
    expect(response).toHaveBeenCalledWith("response_due_date", new Date().toISOString().slice(0,10));
    expect(dashboard.metrics.find(item => item.complaintQueue === "response")?.value).toBe(3);
    expect(parseComplaintQueue("response")).toBe("response");
    expect(overdue).toHaveBeenCalledWith("closure_due_date", new Date().toISOString().slice(0,10));
    expect(dashboard.metrics.find(item => item.complaintQueue === parseComplaintQueue("overdue"))?.value).toBe(2);
    expect(metric?.complaintQueue).toBe("active");
    expect(statuses).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"]);
    expect(parseComplaintQueue(metric?.complaintQueue)).toBe("active");
    expect(parseComplaintQueue("constructor")).toBeUndefined();
    expect(parseComplaintQueue(["mine"])).toBeUndefined();
  });

  it("uses service complaint queues for the Client Service workspace", async () => {
    const eq = vi.fn(async (column:string) => ({count: column === "owner_user_id" ? 1 : column === "response_due_date" ? 2 : 3, error:null}));
    const is = vi.fn().mockResolvedValue({count: 3, error:null});
    const filters = { eq, is, count: 4, error: null, lt: vi.fn().mockResolvedValue({ count: 2 }), or: vi.fn() };
    filters.or.mockReturnValue(filters);
    from.mockImplementation((table) => ({
      select: () => ({
        eq: async () => ({ data: [] }),
        in: () => filters,
      }),
    }));
    const dashboard = await fetchDepartmentDashboard("service", "service-user");
    expect(eq).toHaveBeenCalledWith("owner_user_id","service-user");
    expect(is).toHaveBeenCalledWith("owner_user_id",null);
    const today = new Date().toISOString().slice(0,10);
    expect(eq).toHaveBeenCalledWith("response_due_date",today);
    expect(eq).toHaveBeenCalledWith("closure_due_date",today);
    expect(filters.or).toHaveBeenCalledTimes(2);
    expect(dashboard.metrics.map(m => m.complaintQueue)).toEqual(["active", "response", "mine", "unassigned", "responseToday", "closureToday", "overdue"]);
    expect(dashboard.metrics.map(m => m.value)).toEqual([4, 2, 1, 3, 2, 3, 2]);
    expect(dashboard.actions.some(a => a.to === "/customer-service/warranty")).toBe(true);
  });

  it("shows actual zero mechanical tasks and an unavailable CAD count", async () => {
    from.mockReturnValue({ select: () => ({ eq: async () => ({ data: [] }) }) });

    const dashboard = await fetchDepartmentDashboard("mechanical");
    expect(dashboard.metrics.map(({ value }) => value)).toEqual([null, 0, 0, 0]);
    expect(dashboard.documentCount).toBeNull();
    expect(dashboard.recentDocuments).toBeNull();
  });

  it("distinguishes an unavailable operational count from a successful zero", async () => {
    const purchaseCounts = [
      { count: null, error: new Error("Unavailable") },
      { count: 0, error: null },
    ];
    from.mockImplementation((table: string) => ({
      select: () => ({
        eq: async () => ({ data: [] }),
        in: async () => (table === "purchase_orders" ? purchaseCounts.shift() : { count: 0 }),
      }),
    }));

    const dashboard = await fetchDepartmentDashboard("procurement");
    expect(dashboard.metrics.slice(0, 3).map(({ value }) => value)).toEqual([null, 0, 0]);
  });

  it("includes an overdue low-priority task in today's focus", () => {
    const overdue = {
      id: "overdue",
      title: "Read evidence",
      status: "todo",
      priority: "low",
      due_date: "2026-09-23",
    } as ProjectTask;

    expect(departmentTaskFocus([overdue], "today", "2026-09-24").map(({ id }) => id)).toEqual([
      "overdue",
    ]);
  });
  it("counts overdue open work and excludes completed and other department tasks", () => {
    const overdue = {
      id: "overdue", department: "mechanical", status: "todo", priority: "low", due_date: "2026-09-23",
    } as ProjectTask;
    const tasks: ProjectTask[] = [
      overdue,
      { ...overdue, id: "upcoming", due_date: "2026-09-25" },
      { ...overdue, id: "completed", status: "done", priority: "high" },
      { ...overdue, id: "other-department", department: "production", priority: "urgent" },
    ];
    expect(departmentQuickView(tasks, "mechanical", "2026-09-24")).toEqual({
      today: 1, priority: 0, pending: 2,
    });
  });
});
