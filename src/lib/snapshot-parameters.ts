import labels from "@/components/sales/intake-labels.json";
import type { MasterSpecificationDraft } from "./master-specification";

export function snapshotParameters(draft: MasterSpecificationDraft): MasterSpecificationDraft {
  if (!draft.guidedParameters?.length) return draft;
  return { ...draft, guidedParameters: snapshotRows(draft.guidedParameters) };
}

export function snapshotRows(rows: Array<{ id: string; value: string }>) {
  const seen = new Set<string>();
  return rows.map(({ id, value }) => {
    if (seen.has(id)) throw new Error("Review the repeated requirement " + id + ".");
    seen.add(id);
    if (!Object.hasOwn(labels, id)) return { id, value };
    const entry = labels[id as keyof typeof labels];
    return { id, value, question: entry.name, unit: entry.unit };
  });
}
