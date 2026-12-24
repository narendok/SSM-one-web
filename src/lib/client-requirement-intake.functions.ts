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
    const args = {
      p_opportunity_id: data.opportunityId,
      p_customer_id: data.customerId,
      p_title: data.title,
      p_customer_reference: data.customerReference,
      p_requirement_data: {
        description: data.description,
        ...(data.intakePolicy ? { intakePolicy: data.intakePolicy } : {}),
        ...(data.guidedParameters?.length ? { guidedParameters: snapshotRows(data.guidedParameters) } : {}),
      },
      p_request_key: data.requestKey,
    };
    const db = context.supabase as any;
    const { data: requirementId, error } = await db.rpc("submit_external_customer_requirement", args);
    if (error || typeof requirementId !== "string") throw new Error(error?.message ?? "Could not submit the requirement.");
    const receipt = await db.rpc("verify_external_intake_receipt", {
      ...args, p_requirement_id: requirementId,
    });
    if (receipt.error || receipt.data !== requirementId) {
      throw new Error("The saved requirement could not be confirmed. Retry the original submission.");
    }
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
