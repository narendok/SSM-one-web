import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();
const requirement = z.object({ requirementId: uuid });
const status = z.enum([
  "draft",
  "internal_review",
  "sent",
  "customer_authorized",
  "declined",
  "expired",
]);
const editor = z.object({
  revision_number: z.number().int().nonnegative(),
  quotation_reference: z.string().nullable(),
  currency: z.string(),
  quoted_amount: z.number().nullable(),
  status,
  authorization_reference: z.string().nullable(),
  notes: z.string().nullable(),
});

export const readSalesCommercialEditor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => requirement.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "read_sales_commercial_editor",
      { p_requirement: data.requirementId },
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return null;
    if (error) throw new Error("Commercial terms could not be loaded.");
    return z.array(editor).max(1).parse(rows)[0] ?? null;
  });

export const saveSalesCommercialEditor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    requirement
      .extend({
        expectedRevision: z.number().int().nonnegative(),
        requestKey: uuid,
        quotation: z.string().trim().max(160),
        currency: z.string().trim().min(3).max(8),
        amount: z.number().nonnegative().nullable(),
        status,
        authorization: z.string().trim().max(240),
        notes: z.string().trim().max(4000),
      })
      .refine((data) => data.status !== "customer_authorized" || Boolean(data.authorization), {
        message: "Customer authorization reference is required.",
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const args = {
      p_requirement_id: data.requirementId,
      p_expected_revision_number: data.expectedRevision,
      p_request_key: data.requestKey,
    };
    const db = context.supabase as any;
    const saved = await db.rpc("save_sales_commercial_record", {
      ...args,
      p_quotation_reference: data.quotation || null,
      p_currency: data.currency,
      p_quoted_amount: data.amount,
      p_status: data.status,
      p_authorization_reference: data.authorization || null,
      p_notes: data.notes || null,
    });
    if (saved.error)
      throw new Error(
        saved.error.code === "P0001"
          ? saved.error.message
          : "Commercial save could not be confirmed. Retry the same submission.",
      );
    const receipt = await db.rpc("read_sales_commercial_save_receipt", args);
    const row = receipt.data?.[0];
    if (
      receipt.error ||
      receipt.data?.length !== 1 ||
      !uuid.safeParse(saved.data?.[0]?.id).success ||
      row?.commercial_record_id !== saved.data?.[0]?.id ||
      row?.request_key !== data.requestKey ||
      row?.requirement_id !== data.requirementId ||
      row?.commercial_revision_number !== data.expectedRevision + 1 ||
      !uuid.safeParse(row?.audit_id).success
    ) {
      throw new Error("Commercial save receipt could not be confirmed. Retry the same submission.");
    }
    return { revision: data.expectedRevision + 1 };
  });
