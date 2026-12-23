import { expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

const { insert, write } = vi.hoisted(() => ({ insert: vi.fn(), write:vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc:write,from: () => ({ insert }) } }));

import { createRfq, reviewPhase6Record, savePhase6Record, updateIncomingInspection } from "./phase6.functions";

it.each([
  ["ACCEPTED", "2026-09-26", "reviewer", true],
  ["ACCEPTED", "2026-09-26", "other-reviewer", false],
  ["HOLD", "2026-09-26", "reviewer", false],
  ["ACCEPTED", null, "reviewer", false],
  [null, null, null, false],
] as const)("confirms inspection disposition %s with timestamp %s and reviewer %s", async (actual, dispositionAt, reviewer, confirmed) => {
  const id = "00000000-0000-4000-8000-000000000050";
  const saved = actual ? { id, status: actual, findings: "Verified lot", disposition_at: dispositionAt, disposition_by: reviewer } : null;
  const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: saved, error: null }) }));
  eq.mockReturnValueOnce({ maybeSingle: async () => ({ data: { id } as typeof saved, error: null }) });
  write.mockReset().mockResolvedValue({error:null});
  const rpc = vi.fn(async (name: string) => ({ data: name === "has_permission" ? true : null, error: null }));
  const handler = updateIncomingInspection as unknown as (input: unknown) => Promise<unknown>;
  const result = handler({
    data: { id, sample: { inspected: 3, defective: 0 }, expected: "2026-09-26T01:00:00Z", status: "ACCEPTED", findings: "Verified lot" },
    context: { userId: "reviewer", supabase: { rpc, from: () => ({ select: () => ({ eq }) }) } },
  });
  if (confirmed) await expect(result).resolves.toEqual(saved);
  else await expect(result).rejects.toThrow("could not be confirmed");
  expect(write).toHaveBeenCalledWith("record_iqc_disposition", expect.objectContaining({p_actor:"reviewer",p_id:id,p_inspected:3,p_defective:0,p_expected:"2026-09-26T01:00:00Z"}));
  expect(eq).toHaveBeenCalledWith("id", id);
});

it.each([
  [false, "42501", "Inspection unavailable"],
  [true, "42501", "inspection service denied"],
  [true, "P0004", "inspection changed"],
] as const)("guards IQC visibility %s and decision errors %s", async (visible, code, message) => {
  const id = "00000000-0000-4000-8000-000000000050";
  const rpc = vi.fn().mockResolvedValue({data:true,error:null});
  write.mockReset().mockResolvedValue({error:{code}});
  const eq = () => ({maybeSingle: async () => ({data:visible ? {id} : null,error:null})});
  const handler = updateIncomingInspection as unknown as (input: unknown) => Promise<unknown>;
  await expect(handler({
    data: { id, expected: "2026-09-26T01:00:00Z", status: "HOLD", findings: null },
    context: { userId: "reviewer", supabase: { rpc, from: () => ({select: () => ({eq})}) } },
  })).rejects.toThrow(message);
  expect(write).toHaveBeenCalledTimes(visible ? 1 : 0);
});
it.each([true, false])("derives milestone currency and checks the selected PO vendor (%s)", async (matchesVendor) => {
  insert.mockReset().mockReturnValue({
    select: () => ({ single: async () => ({ data: { id: "milestone" }, error: null }) }),
  });
  const eq = vi.fn(() => ({
    maybeSingle: async () => ({ data: { vendor_id: "vendor-a", status: "SENT", currency: "USD" }, error: null }),
  }));
  const handler = savePhase6Record as unknown as (input: unknown) => Promise<unknown>;
  const result = handler({
    data: {
      table: "payment_milestones",
      payload: {
        po_id: "order-a", vendor_id: matchesVendor ? "vendor-a" : "vendor-b",
        milestone_type: "Advance", amount: 100, currency: "INR",
      },
    },
    context: {
      userId: "finance-a",
      supabase: { rpc: async () => ({ data: true, error: null }), from: () => ({ select: () => ({ eq }) }) },
    },
  });
  if (matchesVendor) {
    await expect(result).resolves.toEqual({ id: "milestone" });
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      po_id: "order-a", vendor_id: "vendor-a", currency: "USD", requested_by: "finance-a",
    }));
  } else {
    await expect(result).rejects.toThrow("The vendor must match the purchase order.");
    expect(insert).not.toHaveBeenCalled();
  }
  expect(eq).toHaveBeenCalledWith("id", "order-a");
});

it.each(["PAID", "APPROVED"])("checks the recorded status after marking a milestone paid (%s)", async (storedStatus) => {
  const maybeSingle = vi.fn()
    .mockResolvedValueOnce({ data: { status: "APPROVED", approved_by:"manager", approved_at:"2026-09-26" }, error: null })
    .mockResolvedValueOnce({ data: { status: storedStatus, approval_notes:"Payment reference: UTR-1" }, error: null });
  const rpc = vi.fn(async () => ({ data: true, error: null }));
  const eq = vi.fn((_column: string, _value: string) => ({ maybeSingle }));
  const handler = reviewPhase6Record as unknown as (input: unknown) => Promise<unknown>;
  const result = handler({
    data: { recordType: "payment_milestone", recordId: "milestone-one", decision: "PAID", paymentReference:"UTR-1" },
    context: { userId: "finance-a", supabase: { rpc, from: () => ({ select: () => ({ eq }) }) } },
  });

  if (storedStatus === "PAID") await expect(result).resolves.toBeUndefined();
  else await expect(result).rejects.toThrow("The milestone decision could not be confirmed.");
  expect(rpc).toHaveBeenCalledWith("review_phase6_record",expect.objectContaining({_notes:"Payment reference: UTR-1"}));
  expect(eq.mock.calls).toEqual([["id", "milestone-one"], ["id", "milestone-one"]]);
  expect(rpc).toHaveBeenCalledWith("review_phase6_record", expect.objectContaining({
    _record_id: "milestone-one", _decision: "PAID",
  }));
});

it("requires an observed defect before submitting a rejection", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const handler = updateIncomingInspection as unknown as (input: unknown) => Promise<unknown>;
  await expect(handler({
    data: { id: "00000000-0000-4000-8000-000000000050", status: "REJECTED", findings: "   " },
    context: { userId: "reviewer", supabase: { rpc } },
  })).rejects.toThrow("Enter the observed defect");
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("has_permission", expect.anything());
});

it.each(["status", "verified_by", "verified_at", "inspection_id", "created_by"])("keeps %s outside manual NCR creation", async key => {
  const handler = savePhase6Record as unknown as (input: unknown) => Promise<unknown>;
  await expect(handler({
    data: { table: "supplier_ncrs", payload: { ncr_number: "A", issue_summary: "Crack",
      vendor_id: "00000000-0000-4000-8000-000000000050", [key]: "override" } },
    context: { userId: "qa", supabase: { rpc: async () => ({ data: true }) } },
  })).rejects.toThrow("managed separately");
});

it("binds the signed-in author and lets the database assign the initial NCR state", async () => {
  const vendor_id = "00000000-0000-4000-8000-000000000050";
  insert.mockReturnValueOnce({ select: () => ({ single: async () => ({ data: { id: "n" } }) }) });
  const handler = savePhase6Record as unknown as (input: unknown) => Promise<unknown>;
  const payload = { ncr_number: "A", issue_summary: "Crack", vendor_id, response_due_date: null };
  await expect(handler({
    data: { table: "supplier_ncrs", payload },
    context: { userId: "qa", supabase: { rpc: async () => ({ data: true }),
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: vendor_id } }) }) }) }) } },
  })).resolves.toEqual({ id: "n" });
  expect(insert).toHaveBeenLastCalledWith({ ...payload, created_by: "qa" });
});

it.each(["", "  ", "bad\nref", "ok"])("prevents incomplete payment evidence (%s)",async paymentReference=>{
  const rpc=vi.fn().mockResolvedValue({data:true});
  const handler=reviewPhase6Record as unknown as (input:unknown)=>Promise<unknown>;
  await expect(handler({data:{recordType:"payment_milestone",recordId:"m",decision:"PAID",paymentReference},
    context:{userId:"u",supabase:{rpc,from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{status:"APPROVED"}})})})})}}
  })).rejects.toThrow(paymentReference==="ok" ? /approved payment/ : /payment reference/);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("reports a paid record without its expected reference for reconciliation", async()=>{
  const handler=reviewPhase6Record as unknown as (input:unknown)=>Promise<unknown>;
  const maybeSingle=vi.fn().mockResolvedValueOnce({data:{status:"APPROVED",approved_by:"manager",approved_at:"2026-09-26"}})
    .mockResolvedValueOnce({data:{status:"PAID",approval_notes:"Payment reference: UTR-10"}});
  await expect(handler({data:{recordType:"payment_milestone",recordId:"m",decision:"PAID",paymentReference:"UTR-1"},
    context:{userId:"u",supabase:{rpc:async()=>({data:true}),from:()=>({select:()=>({eq:()=>({maybeSingle})})})}}
  })).rejects.toThrow(/Reconcile the record/);
});

it.each(["approved", "revoked", "inactive", "denied", "wrong supplier", "wrong project"])(
  "checks RFQ approval, supplier eligibility and saved links (%s)", async (scenario) => {
    const rpc = vi.fn(async (name: string) => {
      if (name === "has_permission") return { data: true };
      return scenario === "denied" ? { error: { code: "42501" } } : { data: "rfq" };
    });
    write.mockReset().mockImplementation(rpc);
    const from = (table: string) => ({
      select() { return this; }, eq() { return this; }, in() { return this; },
      count: scenario === "inactive" ? 0 : 1,
      single: async () => table === "purchase_requests"
        ? { data: scenario === "revoked" ? null : { project_id: "project" } }
        : { data: {
          purchase_request_id: "pr", created_by: "actor", response_due_date: null,
          project_id: scenario === "wrong project" ? "other" : "project",
          rfq_vendors: [{ vendor_id: scenario === "wrong supplier" ? "other" : "vendor" }],
        } },
    });
    const handler = createRfq as unknown as (input: unknown) => Promise<unknown>;
    const result = handler({
      data: { requestKey:"request", purchaseRequestId: "pr", vendorIds: ["vendor"] },
      context: { userId: "actor", supabase: { rpc, from } },
    });
    if (scenario === "approved") await expect(result).resolves.toBe("rfq");
    else if (scenario === "revoked" || scenario === "inactive") {
      await expect(result).rejects.toThrow(/approved/);
      expect(rpc).toHaveBeenCalledTimes(2);
      return;
    } else await expect(result).rejects.toThrow(scenario === "denied" ? /permissions/ : /before retrying/);
    expect(write).toHaveBeenCalledWith("save_supplier_sourcing",{p_actor:"actor",p_request:"request",p_kind:"RFQ",p_payload:{
      _purchase_request_id: "pr", _project_id: "project", _response_due_date: null,
      _terms: "", _vendor_ids: ["vendor"]},
    });
  },
);
import { quotationInput } from "./quotation-input";
import { createQuotation } from "./phase6.functions";

const quotation = {currency:"USD",requestKey:"b3214567-1234-4567-8123-123456789abc",
  rfqId: "a3214567-1234-4567-8123-123456789abc",
  vendorId: "b3214567-1234-4567-8123-123456789abc",
  items: [{ description: "Motor", quantity: 2, unit_price: 12 }],
};
it("validates quote dates, item identification, quantities and explicit prices", () => {
  expect(quotationInput.safeParse(quotation).success).toBe(true);
  for (const patch of [{ description: " " }, { unit_price: "" }, { quantity: 0 },
    { unit_price: -1 }, { moq: 0 }, { lead_time_days: -2 }, { unit_price: Infinity }]) {
    expect(quotationInput.safeParse({ ...quotation, items: [{ ...quotation.items[0], ...patch }] }).success).toBe(false);
  }
  expect(quotationInput.safeParse({ ...quotation, quotedAt: "2026-10-20", validUntil: "2026-10-19" }).success).toBe(false);
});
it.each(["valid", "closed", "uninvited", "inactive", "denied", "price", "supplier"])(
  "confirms invitation and recorded supplier quote (%s)", async (scenario) => {
    const rpc = vi.fn(async (name: string) => name === "has_permission" ? { data: true }
      : scenario === "denied" ? { error: { code: "42501" } } : { data: "qid" });
    const from = (table: string) => ({
      select() { return this; }, eq() { return this; },
      single: async () => table === "rfq_vendors" ? { data: scenario === "uninvited" ? null : {
        status: "SENT", rfqs: { status: scenario === "closed" ? "CLOSED" : "SENT" },
        vendors: { is_active: scenario !== "inactive", supplier_status: "APPROVED" },
      } } : { data: {
        created_by: "actor",currency:"USD", rfq_id: quotation.rfqId,
        vendor_id: scenario === "supplier" ? "other" : quotation.vendorId,
        quotation_items: scenario === "price" ? [{ ...quotation.items[0], unit_price: 20 }] : quotation.items,
      } },
    });
    write.mockReset().mockImplementation(rpc);
    const handler = createQuotation as unknown as (input: unknown) => Promise<unknown>;
    const result = handler({ data: quotation, context: { userId: "actor", supabase: { rpc, from } } });
    if (scenario === "valid") {await expect(result).resolves.toBe("qid");expect(write).toHaveBeenCalledWith("save_supplier_sourcing",expect.objectContaining({p_actor:"actor",p_request:quotation.requestKey,p_kind:"QUOTE",p_payload:expect.objectContaining({_currency:"USD"})}));}
    else if (["closed", "uninvited", "inactive"].includes(scenario)) {
      await expect(result).rejects.toThrow(/invitation/);
      expect(rpc).toHaveBeenCalledTimes(2);
    } else await expect(result).rejects.toThrow(scenario === "denied" ? /permissions/ : /before retrying/);
  },
);
