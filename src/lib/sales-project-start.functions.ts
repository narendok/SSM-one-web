import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();
const baseline = z.object({ baselineId: uuid });

export const readSalesProjectStartEligibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => baseline.parse(input))
  .handler(async ({ data, context }) => {
    const { data: eligible, error } = await (context.supabase as any).rpc(
      "read_sales_project_start_eligibility",
      { p_baseline: data.baselineId },
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return false;
    if (error) throw new Error("Project start eligibility could not be verified.");
    return eligible === true;
  });

export const readSalesDirectPilotReadiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => baseline.parse(input))
  .handler(async ({ data, context }) => {
    const { data: ready, error } = await (context.supabase as any).rpc(
      "read_sales_direct_pilot_readiness",
      { p_baseline: data.baselineId },
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return false;
    if (error) throw new Error("Direct Pilot readiness could not be verified.");
    return ready === true;
  });

export const startSalesResearchProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    baseline
      .extend({
        departmentId: uuid,
        decision: z.enum(["RESEARCH_POC", "DIRECT_PILOT"]).default("RESEARCH_POC"),
        notes: z.string().trim().min(3).max(4000),
        requestKey: uuid,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: projectId, error } = await (context.supabase as any).rpc("start_sales_project", {
      p_baseline: data.baselineId,
      p_department: data.departmentId,
      p_decision: data.decision,
      p_notes: data.notes,
      p_request_key: data.requestKey,
    });
    if (error)
      throw new Error(
        "Project start could not be confirmed. Retry this decision or refresh the baseline.",
      );
    return uuid.parse(projectId);
  });

export const listMyDirectPilotReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any).rpc(
      "list_my_sales_direct_pilot_reviews",
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return [];
    if (error) throw new Error("Assigned Direct Pilot reviews could not be loaded.");
    return z
      .array(
        z.object({
          baseline_id: uuid,
          baseline_number: z.string(),
          department_id: uuid,
          department_name: z.string(),
          requirement_title: z.string(),
          evidence_reference: z.string().nullable(),
          justification: z.string().nullable(),
          reviewed_at: z.string().datetime({ offset: true }).nullable(),
        }),
      )
      .parse(data);
  });

export const recordMyDirectPilotReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    baseline
      .extend({
        departmentId: uuid,
        evidenceReference: z.string().trim().min(3).max(1000),
        justification: z.string().trim().min(10).max(4000),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: saved, error } = await (context.supabase as any).rpc(
      "record_sales_direct_pilot_review",
      {
        p_baseline: data.baselineId,
        p_department: data.departmentId,
        p_evidence_reference: data.evidenceReference,
        p_justification: data.justification,
      },
    );
    if (error || saved !== true)
      throw new Error(
        "The decision could not be confirmed. Check that the review is still assigned to you and the baseline is current.",
      );
    return { saved: true };
  });
