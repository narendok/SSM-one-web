import { checkSpecification } from "./specification-readback";
import { snapshotParameters } from "./snapshot-parameters";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { masterSpecificationSaveSchema, masterSpecificationTitle } from "./master-specification";

async function requireSalesManage(sb: any, userId: string) { const { data, error } = await sb.rpc("has_permission", { _user_id: userId, _permission_key: "sales.manage" }); if (error || !data) throw new Error("You do not have permission to manage sales records."); }

export const saveMasterSpecification = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => masterSpecificationSaveSchema.parse(data)).handler(async ({ data, context }) => {
  const sb = context.supabase as any;
  // The protected server boundary verifies the actor before requesting the
  // database transaction; the transaction independently derives auth.uid().
  await requireSalesManage(sb, context.userId);
  const { data: opportunity, error: opportunityError } = await sb.from("sales_opportunities").select("id,customer_id").eq("id", data.opportunityId).maybeSingle();
  if (opportunityError || !opportunity) throw new Error("The proposed project is unavailable.");
  for (const source of data.draft.submittedAnswerSources ?? []) {
    const result = await sb.from("customer_requirement_revisions")
      .select("id,customer_requirements!inner(opportunity_id,customer_id)")
      .eq("requirement_id",source.requirementId).eq("revision_number",source.revision)
      .eq("customer_requirements.opportunity_id",opportunity.id)
      .eq("customer_requirements.customer_id",opportunity.customer_id).maybeSingle();
    if(result.error || !result.data) throw new Error("A customer source revision is unavailable for this opportunity.");
  }
  const snapshot = snapshotParameters(data.draft);
  const { data: result, error } = await sb.rpc("save_master_specification_version", { p_specification_id: data.specificationId, p_opportunity_id: opportunity.id, p_customer_id: opportunity.customer_id, p_title: masterSpecificationTitle(data.draft), p_expected_version: data.expectedVersion, p_change_summary: data.changeSummary, p_specification_data: snapshot });
  if (error || !result) throw new Error(error?.message ?? "Could not save the Master Specification.");
  const receipt = Array.isArray(result) ? result[0] : result;
  if (!receipt || typeof receipt.specification_id !== "string" || typeof receipt.version_id !== "string" || typeof receipt.version_number !== "number" || typeof receipt.specification_number !== "string") throw new Error("The Master Specification save receipt was incomplete.");
  const readback = receipt.version_number !== data.expectedVersion + 1 ||
    (data.specificationId !== null && data.specificationId !== receipt.specification_id)
    ? "mismatch" as const
    : await checkSpecification(snapshot, () => sb.from("master_specification_versions")
      .select("specification_data,master_specifications!master_specification_versions_specification_id_fkey!inner(opportunity_id,customer_id,specification_number)")
      .eq("id", receipt.version_id)
      .eq("specification_id", receipt.specification_id)
      .eq("version_number", receipt.version_number)
      .eq("master_specifications.opportunity_id", opportunity.id)
      .eq("master_specifications.customer_id", opportunity.customer_id)
      .eq("master_specifications.specification_number", receipt.specification_number)
      .maybeSingle());
  return { readback, specificationId: receipt.specification_id, versionId: receipt.version_id, versionNumber: receipt.version_number, specificationNumber: receipt.specification_number };
});