import type { MasterSpecificationSummary, SalesOpportunity } from "./sales";

export function salesSpecificationLink(
  opportunity: Pick<SalesOpportunity, "id" | "customer"> | null | undefined,
  records: readonly MasterSpecificationSummary[] = [],
) {
  const linked = opportunity?.id ? records.filter(row => row.opportunity_id === opportunity.id) : [];
  const matches = linked.filter(row => row.customer_id && row.customer_id === opportunity?.customer?.id);
  return {
    specification: matches.length === 1 ? matches[0] : null,
    conflict: linked.length > 0 && matches.length !== 1,
  };
}
