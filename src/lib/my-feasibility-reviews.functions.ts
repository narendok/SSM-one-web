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
    requirement_summary: z.string().nullish(),
    workstreams: z.array(z.string()).nullish(),
    source_current: z.boolean().default(true), // Legacy RPC returns current pairs only.
    department_name: z.string(),
    status: z.string(),
    findings: z.string().nullable(),
    assumptions: z.string().nullable(),
    risks: z.string().nullable(),
    resolution: z.string().nullable(),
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

export const resolveMyFeasibilityConditions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        reviewId: uuid,
        sourceRevisionId: uuid,
        masterVersionId: uuid,
        resolution: z.string().trim().min(10).max(12000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: saved, error } = await (context.supabase as any).rpc(
      "resolve_sales_feasibility_conditions",
      {
        p_review: data.reviewId,
        p_source_revision: data.sourceRevisionId,
        p_master_version: data.masterVersionId,
        p_resolution: data.resolution,
      },
    );
    if (error || saved !== true)
      throw new Error(
        "Could not confirm the resolution. Check the assigned review and current revision.",
      );
    return data.resolution;
  });
