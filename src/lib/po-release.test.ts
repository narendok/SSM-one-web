import { vi, it, expect, afterEach } from "vitest";
import { sendPoEmail } from "./po-email.functions";
import { renderPoHtml } from "./po-html";
import { dispatchAllowed } from "./po-release";
import type { PurchaseOrder } from "./procurement";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
const record = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: record } }));
const po = {
  id: "p",
  po_number: "PO-1",
  currency: "INR",
  total_amount: 10,
  tax_amount: 0,
  status: "DRAFT",
  quote_release_required: true,
  created_at: "2026-11-10",
} as PurchaseOrder;
const approved = { ...po, approved_at: "2026-11-11", approved_by: "buyer" };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("labels pending and released prints and preserves legacy behavior", () => {
  expect(renderPoHtml(po)).toContain("INTERNAL DRAFT");
  expect(renderPoHtml(approved)).toContain("Revision 1 · Purchase lead released");
  expect(dispatchAllowed({ ...po, quote_release_required: false })).toBe(true);
  expect(dispatchAllowed({ ...approved, status: "CANCELLED" })).toBe(false);
});
it.each([
  "permission",
  "pending",
  "cancelled",
  "denied record",
  "stale record",
  "duplicate",
  "manual",
  "uncertain",
  "refused",
  "ok",
])("enforces PO send gate and verifies record: %s", async (scenario) => {
  const email = vi
    .fn()
    .mockResolvedValue({
      ok: !["uncertain", "refused"].includes(scenario),
      status: scenario === "uncertain" ? 504 : 400,
    });
  record
    .mockReset()
    .mockImplementation(async (_, args) =>
      scenario === "duplicate" || (scenario === "denied record" && args.p_action === "ACCEPTED")
        ? { error: { code: "test" } }
        : { data: "attempt" },
    );
  vi.stubGlobal("fetch", email);
  vi.stubEnv("LOVABLE_API_KEY", "test");
  vi.stubEnv("RESEND_API_KEY", "test");
  const to = "buyer@example.invalid";
  const rpc = vi.fn(async (name: string) =>
    name === "has_permission"
      ? { data: scenario !== "permission" }
      : { error: scenario === "denied record" ? {} : null },
  );
  const from = () => ({
    select() {
      return this;
    },
    eq() {
      return this;
    },
    maybeSingle: async () => ({
      data:
        scenario === "pending"
          ? po
          : scenario === "cancelled"
            ? { ...approved, status: "CANCELLED" }
            : approved,
    }),
    single: async () => ({
      data: { sent_to: to, sent_at: scenario === "stale record" ? null : "2026-11-12" },
    }),
  });
  const handler = sendPoEmail as unknown as (input: unknown) => Promise<unknown>;
  const result = handler({
    data: { po_id: "p", to, previous: null, manual: scenario === "manual" },
    context: { userId: "actor", supabase: { from, rpc } },
  });
  if (["permission", "pending", "cancelled"].includes(scenario)) {
    await expect(result).rejects.toThrow(/permission|release/);
    expect(email).not.toHaveBeenCalled();
  } else if (scenario === "duplicate" || scenario === "uncertain") {
    await expect(result).rejects.toThrow(/pending|uncertain/);
    expect(email).toHaveBeenCalledTimes(scenario === "duplicate" ? 0 : 1);
    expect(record).toHaveBeenCalledTimes(1);
  } else if (scenario === "refused") {
    await expect(result).resolves.toMatchObject({ sent: false });
    expect(record).toHaveBeenLastCalledWith(
      "record_purchase_dispatch",
      expect.objectContaining({ p_action: "REFUSED", p_attempt: "attempt" }),
    );
  } else if (scenario === "manual") {
    await expect(result).resolves.toMatchObject({ sent: true });
    expect(email).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      "record_purchase_dispatch",
      expect.objectContaining({ p_action: "MANUAL", p_actor: "actor" }),
    );
  } else {
    const res = (await result) as { sent: boolean; recordPending?: boolean };
    expect(res.sent).toBe(true);
    expect(Boolean(res.recordPending)).toBe(scenario !== "ok");
    expect(email).toHaveBeenCalledTimes(1);
  }
});
