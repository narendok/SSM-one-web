import { checkSpecification } from "./specification-readback";
import { snapshotParameters } from "./snapshot-parameters";
import type { MasterSpecificationDraft } from "./master-specification";

export type ProposalCheck = {
  opportunityId: string;
  customerId: string;
  specificationId: string;
  specificationNumber: string;
  versionId: string;
  versionNumber: number;
  draft: MasterSpecificationDraft;
};

export async function verifySavedProposal(saved: ProposalCheck) {
  if (
    saved.versionNumber !== 1 ||
    !saved.versionId ||
    !saved.specificationId ||
    !saved.customerId ||
    !saved.opportunityId ||
    !saved.specificationNumber
  )
    return "mismatch" as const;
  return checkSpecification(snapshotParameters(saved.draft), async () => {
    const { supabase } = await import("@/integrations/supabase/client");
    return supabase
      .from("master_specification_versions")
      .select(
        "specification_data,master_specifications!master_specification_versions_specification_id_fkey!inner(opportunity_id,customer_id,specification_number)",
      )
      .eq("id", saved.versionId)
      .eq("specification_id", saved.specificationId)
      .eq("version_number", saved.versionNumber)
      .eq("master_specifications.opportunity_id", saved.opportunityId)
      .eq("master_specifications.customer_id", saved.customerId)
      .eq("master_specifications.specification_number", saved.specificationNumber)
      .maybeSingle();
  });
}
