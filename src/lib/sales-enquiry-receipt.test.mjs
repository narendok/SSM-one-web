import { expect, it, vi } from "vitest";
import { createSalesEnquiry } from "./sales.functions";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware() { return this; },
    inputValidator() { return this; },
    handler(fn) { return fn; },
  }),
}));

const summary = "Pilot\n\nSelected Master Parameters (1):\nINT-0047: 24 V";
function save({ allowed = true, activityError = false, returned = summary } = {}) {
  const single = vi.fn().mockResolvedValue({ data: { id: "e1", enquiry_number: "ENQ-42", requirement_summary: returned } });
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn(() => ({ select }));
  const log = vi.fn().mockResolvedValue({ error: activityError ? { message: "write failed" } : null });
  const supabase = {
    rpc: vi.fn().mockResolvedValue({ data: allowed }),
    from: table => table === "sales_enquiries" ? { insert } : { insert: log },
  };
  const result = createSalesEnquiry({ data: { requirementSummary: summary }, context: { userId: "employee", supabase } });
  return { result, insert, select, log };
}

it("checks the returned wizard summary and keeps the enquiry receipt on audit failure", async () => {
  const { result, insert, select, log } = save({ activityError: true });
  expect(await result).toEqual({ id: "e1", enquiryNumber: "ENQ-42", activityConfirmed: false, summaryConfirmed: true });
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requirement_summary: summary, created_by: "employee" }));
  expect(select).toHaveBeenCalledWith("id,enquiry_number,requirement_summary");
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ entity_id: "e1", actor_user_id: "employee" }));
});

it("reports a changed summary independently of a successful activity write", async () => {
  expect(await save({ returned: "Pilot" }).result).toMatchObject({ activityConfirmed: true, summaryConfirmed: false });
});

it("checks Sales authority before either write", async () => {
  const { result, insert, log } = save({ allowed: false });
  await expect(result).rejects.toThrow(/permission/);
  expect(insert).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});
