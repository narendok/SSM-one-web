import { expect, it, vi } from "vitest";
import { linkEnquiryCustomer, createSalesEnquiry, createSalesOpportunity } from "./sales.functions";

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

function propose(overrides = {}, contactId = "person", auditResult = async () => ({ error: null }), enquiry = false) {
  const rows = {
    customers: { id: "customer", status: "active" },
    customer_contacts: { customer_id: "customer", is_active: true },
    sales_enquiries: { customer_id: "customer", contact_id: "person", status: "draft" },
    ...overrides,
  };
  const insert = vi.fn(() => ({
    select: () => ({ single: async () => ({ data: { id: "proposal", opportunity_number: "P1" } }) }),
  }));
  const audit = vi.fn(auditResult);
  const supabase = {
    rpc: async () => ({ data: true }),
    from(table) {
      if (table === "sales_opportunities" || (enquiry && table === "sales_enquiries")) return { insert };
      if (table === "activity_log") return { insert: audit };
      return { select: () => ({ eq: (key, id) => {
        expect(key).toBe("id");
        expect(id).toBe(({ customers: "customer", customer_contacts: "person", sales_enquiries: "source" })[table]);
        return { single: async () => ({ data: rows[table], error: rows[table] ? null : "unavailable" }) };
      } }) };
    },
  };
  const result = (enquiry ? createSalesEnquiry : createSalesOpportunity)({
    context: { supabase, userId: "sales" },
    data: { customerId: "customer", enquiryId: "source", contactId, name: "Pilot" },
  });
  return { result, insert, audit };
}

it.each([
  { customers: null },
  { customers: { id: "customer", status: "archived" } },
  { customer_contacts: { customer_id: "other", is_active: true } },
  { customer_contacts: { customer_id: "customer", is_active: false } },
  { sales_enquiries: null },
  { sales_enquiries: { customer_id: "other" } },
  { sales_enquiries: { customer_id: "customer", contact_id: "other" } },
  { sales_enquiries: { customer_id: "customer", status: "archived" } },
])("rejects stale or mismatched proposal sources before any insert %#", async rows => {
  const { result, insert, audit } = propose(rows);
  await expect(result).rejects.toThrow(/customer/i);
  expect(insert).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});

it.each(["person", null])("retains the enquiry link with optional contact %s", async contact => {
  const { result, insert, audit } = propose({}, contact);
  expect(await result).toMatchObject({ id: "proposal" });
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    customer_id: "customer", enquiry_id: "source", primary_contact_id: contact,
  }));
  expect(audit).toHaveBeenCalledOnce();
});

it.each([
  async () => ({ error: { message: "log failed" } }),
  async () => { throw new Error("response lost"); },
])("preserves a committed proposal receipt on unconfirmed audit write %#", async write => {
  const { result, insert, audit } = propose({}, "person", write);
  expect(await result).toEqual({ id: "proposal", opportunityNumber: "P1", activityConfirmed: false });
  expect(insert).toHaveBeenCalledOnce();
  expect(audit).toHaveBeenCalledOnce();
});

it("rejects a contact reassigned before enquiry save", async () => {
  const { result, insert } = propose({ customer_contacts: { customer_id: "other", is_active: true } }, "person", undefined, true);
  await expect(result).rejects.toThrow(/active contact/);
  expect(insert).not.toHaveBeenCalled();
});

function linkDraft(block) {
  const update = vi.fn().mockReturnThis();
  const row = {
    update, eq:vi.fn().mockReturnThis(), is:vi.fn().mockReturnThis(), select:vi.fn().mockReturnThis(),
    maybeSingle:async () => ({data:block === "stale" ? null : {id:"draft",customer_id:"buyer"}}),
  };
  const audit = vi.fn().mockResolvedValue({error:block === "audit" ? { message:"offline" } : null});
  const supabase = {
    rpc: async () => ({data:block !== "permission"}),
    from: table => ({
      customers: {select:()=>({eq:()=>({single:async()=>({data:{id:"buyer",status:"active",is_sample:block === "sample"}})})})},
      sales_opportunities: {select:()=>({eq:()=>({limit:async()=>({data:block === "proposal" ? [{}] : []})})})},
      sales_enquiries:row, activity_log:{insert:audit},
    })[table],
  };
  const result = linkEnquiryCustomer({data:{customerId:"buyer",enquiryId:"draft",updatedAt:"revision"},context:{supabase,userId:"seller"}});
  return {result,row,audit};
}
it.each(["sample","permission","proposal","stale"])("does not confirm an invalid customer link: %s",async block=>{
  const {result,row,audit}=linkDraft(block);
  await expect(result).rejects.toThrow();
  if(block!=="stale") expect(row.update).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});
it("only links the unchanged empty draft and keeps the receipt on activity failure",async()=>{
  const {result,row,audit}=linkDraft("audit");
  await expect(result).resolves.toEqual({activityConfirmed:false});
  expect(row.update).toHaveBeenCalledExactlyOnceWith({customer_id:"buyer"});
  expect(row.is.mock.calls).toEqual([["customer_id",null],["contact_id",null]]);
  expect(row.eq.mock.calls).toEqual([["id","draft"],["updated_at","revision"],["status","draft"]]);
  expect(audit).toHaveBeenCalledOnce();
});
