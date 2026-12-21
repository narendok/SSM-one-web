import { snapshotRows } from "./snapshot-parameters";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { clientRequirementIntakeSchema } from "./client-requirement-intake";
import { recordFeasibilityWithReadback, scopedFeasibilityResponseSchema } from "./feasibility-response-save";

async function requireEngineeringManage(sb: any, userId: string) {
  const { data, error } = await sb.rpc("has_permission", { _user_id: userId, _permission_key: "engineering.manage" });
  if (error || !data) throw new Error("You do not have permission to manage engineering feasibility.");
}

export const submitClientRequirement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => clientRequirementIntakeSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: requirementId, error } = await (context.supabase as any).rpc("submit_external_customer_requirement", {
      p_opportunity_id: data.opportunityId,
      p_customer_id: data.customerId,
      p_title: data.title,
      p_customer_reference: data.customerReference,
      p_requirement_data: {
        description: data.description,
        ...(data.guidedParameters?.length ? { guidedParameters: snapshotRows(data.guidedParameters) } : {}),
      },
      p_request_key: data.requestKey,
    });
    if (error || typeof requirementId !== "string") throw new Error(error?.message ?? "Could not submit the requirement.");
    return { requirementId };
  });

export const recordAssignedFeasibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => scopedFeasibilityResponseSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireEngineeringManage(sb, context.userId);
    return recordFeasibilityWithReadback(sb, data);
  });
