import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  recordFeasibilityWithReadback,
  scopedFeasibilityResponseSchema,
} from "./feasibility-response-save";

const uuid = z.string().uuid();
const rows = z.array(
  z.object({
    review_id: uuid,
    requirement_id: uuid,
    source_revision_id: uuid,
    master_specification_version_id: uuid,
    source_revision_number: z.number().int().positive(),
    specification_version_number: z.number().int().positive(),
    requirement_title: z.string(),
    department_name: z.string(),
    status: z.string(),
    findings: z.string().nullable(),
    assumptions: z.string().nullable(),
    risks: z.string().nullable(),
  }),
);

export const listMyFeasibilityReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any).rpc(
      "list_my_sales_feasibility_reviews",
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return [];
    if (error) throw new Error("Assigned feasibility reviews could not be loaded.");
    return rows.parse(data);
  });

export const submitMyFeasibilityReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => scopedFeasibilityResponseSchema.parse(input))
  .handler(({ data, context }) => recordFeasibilityWithReadback(context.supabase as any, data));
