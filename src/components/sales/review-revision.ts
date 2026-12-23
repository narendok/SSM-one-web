import type { FeasibilityReview } from "@/lib/sales";

// A routing hint only. Approval still requires verified immutable source records.
export function reviewRevision(review: FeasibilityReview, current: number | undefined, master?: { number: number; id?: string }) {
  if (!review.source_revision_id || review.source_revision_number == null || current == null)
    return "unverified";
  if (review.source_revision_number !== current) return "other";
  if (!master || !review.master_specification_version_id || !review.master_specification_version_number)
    return "unverified";
  if (master.number !== review.master_specification_version_number) return "other";
  if (master.id && master.id !== review.master_specification_version_id) return "unverified";
  return "current";
}
