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
import { submitClientRequirement } from "./client-requirement-intake.functions";
const handler = submitClientRequirement as unknown as (args: unknown) => Promise<unknown>;
const data = {
  customerId: "customer",
  opportunityId: "opportunity",
  title: "Pilot",
  description: "Manual",
  customerReference: null,
  requestKey: "request",
  intakePolicy: { revision: 2, groups: [1, 7] },
  guidedParameters: [{ id: "INT-0012", value: "South" }],
};
it.each(["saved", "other", null])(
  "verifies the exact reviewed snapshot before confirming %s",
  async (id) => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: "saved" })
      .mockResolvedValueOnce({ data: id });
    const result = handler({ data, context: { supabase: { rpc } } });
    if (id === "saved") await expect(result).resolves.toEqual({ requirementId: "saved" });
    else await expect(result).rejects.toThrow(/could not be confirmed/);
    expect(rpc.mock.calls[0][1].p_requirement_data).toMatchObject({
      description: "Manual",
      guidedParameters: data.guidedParameters,
      intakePolicy: data.intakePolicy,
    });
    expect(rpc.mock.calls[1]).toEqual([
      "verify_external_intake_receipt",
      { ...rpc.mock.calls[0][1], p_requirement_id: "saved" },
    ]);
  },
);
