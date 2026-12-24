import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { saveOffer } from "./hr.functions";
const sent = { updated_at:"2026-09-20T10:00:00Z", id: "offer", status: "sent", created_by: "author", sent_at: "recorded time", approved_by: "reviewer",
  compensation: { annual_compensation: 250, currency: "INR" } };
function run(status: string, current: typeof sent | null, userId = "recruiter", revision = sent.updated_at, auditError = false, lostRace = false) {
  const write = vi.fn();
  const query = { eq: vi.fn().mockReturnThis(), select: () => query, maybeSingle: async () => ({ data: lostRace ? null : { id: "offer", status }, error: null }) };
  const table = {
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: current, error: null }) }) }),
    update: (data: unknown) => { write(data); return query; },
    insert: async () => ({ error: auditError ? {message:"offline"} : null }),
  };
  const result = (saveOffer as unknown as (args: unknown) => Promise<unknown>)({
    data: { previous:current ? {id:current.id, updated_at:revision} : null, applicationId: "application", status, annualCompensation: 999, currency: "USD", notes: "review note" },
    context: { userId, supabase: { rpc: async () => ({ data: true, error: null }), from: () => table } },
  });
  return { result, write, query };
}
it("requires a draft before accepting an offer", async () => {
  const { result, write } = run("accepted", null);
  await expect(result).rejects.toThrow("Save a draft");
  expect(write).not.toHaveBeenCalled();
});
it("disallows the author approving their own pending offer", async () => {
  await expect(run("approved", { ...sent, status: "pending_approval" }, "author").result).rejects.toThrow("different authorized reviewer");
});
it("retains the approved compensation and prior evidence when the candidate accepts", async () => {
  const { result, write } = run("accepted", sent);
  await expect(result).resolves.toEqual({ id: "offer", auditConfirmed:true });
  expect(write).toHaveBeenCalledWith(expect.objectContaining({
    compensation: sent.compensation, approved_by: sent.approved_by, sent_at: sent.sent_at,
  }));
});

it("rejects a stale approval even if status has not changed",async()=>{
  const row=run("approved",{...sent,status:"pending_approval"},"reviewer","older");
  await expect(row.result).rejects.toThrow(/Offer changed/);
  expect(row.write).not.toHaveBeenCalled();
});
it("guards a concurrent update by application and revision",async()=>{
  const row=run("approved",{...sent,status:"pending_approval"},"reviewer",sent.updated_at,false,true);
  await expect(row.result).rejects.toThrow(/confirm/);
  expect(row.query.eq).toHaveBeenCalledWith("updated_at",sent.updated_at);
  expect(row.query.eq).toHaveBeenCalledWith("application_id","application");
});
it("preserves pending compensation until the offer returns to draft",async()=>{
  const row=run("draft",{...sent,status:"pending_approval"});
  await row.result;
  expect(row.write).toHaveBeenCalledWith(expect.objectContaining({compensation:sent.compensation}));
});
it("signals a missing audit after the offer has already been saved",async()=>{
  const row=run("accepted",sent,"recruiter",sent.updated_at,true);
  await expect(row.result).resolves.toEqual({id:"offer",auditConfirmed:false});
  expect(row.write).toHaveBeenCalledTimes(1);
});
