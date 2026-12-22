export function checklistNeedsReview(
  expected: { id: string }[] | null,
  saved: { source_item_id: string | null }[] | null,
) {
  if (!expected || !saved) return true;
  const counts = new Map<string, number>();
  for (const { source_item_id: id } of saved) {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  // Custom steps and retired template items cannot substitute for a current step.
  return expected.some(({ id }) => counts.get(id) !== 1);
}
