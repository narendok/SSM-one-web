import { expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown) => input;
    const builder = {
      middleware: () => builder,
      inputValidator: (validator: typeof validate) => {
        validate = validator;
        return builder;
      },
      handler:
        (handler: (args: unknown) => Promise<unknown>) =>
        ({ data, context }: { data: unknown; context: unknown }) =>
          handler({ data: validate(data), context }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

import { saveSalesCommercialEditor } from "./sales-commercial-editor.functions";

const requirementId = "00000000-0000-4000-8000-000000000001";
const requestKey = "00000000-0000-4000-8000-000000000002";
const recordId = "00000000-0000-4000-8000-000000000003";
const auditId = "00000000-0000-4000-8000-000000000004";

it.each([3, 4])(
  "checks the immutable commercial receipt before confirming revision %i",
  async (receiptRevision) => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ id: recordId }], error: null })
      .mockResolvedValueOnce({
        data: [
          {
            request_key: requestKey,
            requirement_id: requirementId,
            commercial_record_id: recordId,
            commercial_revision_number: receiptRevision,
            audit_id: auditId,
          },
        ],
        error: null,
      });
    const run = saveSalesCommercialEditor as unknown as (args: unknown) => Promise<unknown>;
    const promise = run({
      data: {
        requirementId,
        requestKey,
        expectedRevision: 2,
        quotation: "QT-2",
        currency: "INR",
        amount: 4200,
        status: "customer_authorized",
        authorization: "PO-2",
        notes: "",
      },
      context: { supabase: { rpc } },
    });
    if (receiptRevision === 3) await expect(promise).resolves.toEqual({ revision: 3 });
    else await expect(promise).rejects.toThrow("receipt could not be confirmed");
    expect(rpc).toHaveBeenNthCalledWith(2, "read_sales_commercial_save_receipt", {
      p_requirement_id: requirementId,
      p_expected_revision_number: 2,
      p_request_key: requestKey,
    });
  },
);
