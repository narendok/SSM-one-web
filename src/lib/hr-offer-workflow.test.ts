import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { saveOffer } from "./hr.functions";
const sent = { id: "offer", status: "sent", created_by: "author", sent_at: "recorded time", approved_by: "reviewer",
  compensation: { annual_compensation: 250, currency: "INR" } };
function run(status: string, current: typeof sent | null, userId = "recruiter") {
  const write = vi.fn();
  const query = { eq: () => query, select: () => query, maybeSingle: async () => ({ data: { id: "offer", status }, error: null }) };
  const table = {
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: current, error: null }) }) }),
    update: (data: unknown) => { write(data); return query; },
    insert: async () => ({ error: null }),
  };
  const result = (saveOffer as unknown as (args: unknown) => Promise<unknown>)({
    data: { applicationId: "application", status, annualCompensation: 999, currency: "USD", notes: "review note" },
    context: { userId, supabase: { rpc: async () => ({ data: true, error: null }), from: () => table } },
  });
  return { result, write };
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
  await expect(result).resolves.toEqual({ id: "offer" });
  expect(write).toHaveBeenCalledWith(expect.objectContaining({
    compensation: sent.compensation, approved_by: sent.approved_by, sent_at: sent.sent_at,
  }));
});
