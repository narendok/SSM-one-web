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
