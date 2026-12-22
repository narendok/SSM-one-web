import type { FeasibilityReview } from "@/lib/sales";

// A routing hint only. Approval still requires verified immutable source records.
export function reviewRevision(review: FeasibilityReview, current?: number) {
  if (!review.source_revision_id || review.source_revision_number == null || current == null)
    return "unverified";
  return review.source_revision_number === current ? "current" : "other";
}
