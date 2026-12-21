import type { RevisionParameter } from "@/lib/revision-parameter";
import labels from "./intake-labels.json";

export type EditableParameter = { id: string; value: string; included: boolean };

export function ParameterChanges({
  before,
  rows,
}: {
  before: RevisionParameter[];
  rows: EditableParameter[];
}) {
  const saved = new Map(before.map((row) => [row.id, row]));
  const changes = rows
    .map(({ id, value, included }) => {
      const old = saved.get(id);
      if (!included && !old) return null;
      const current = Object.hasOwn(labels, id) ? labels[id as keyof typeof labels] : undefined;
      const wordingChanged = Boolean(
        old && (old.question !== current?.name || old.unit !== current?.unit),
      );
      if (included && old && old.value === value.trim() && !wordingChanged) return null;
      const action = !included
        ? "Removed"
        : !old
          ? "Added"
          : old.value !== value.trim()
            ? "Changed"
            : "Catalogue update";
      return (
        <li key={id} className="space-y-1 py-2">
          <strong>
            {action} · {id}
          </strong>
          {old && <p>Previous value · {old.value}</p>}
          {included && <p>New value · {value.trim() || "Missing"}</p>}
          {old && (wordingChanged || !included) && (
            <p>
              Previous question and unit · {old.question ?? "Not recorded"} ·{" "}
              {old.unit ?? "Not recorded"}
            </p>
          )}
          {included && (!old || wordingChanged) && (
            <p>
              New question and unit · {current?.name ?? "Unmapped"} ·{" "}
              {current?.unit ?? "Not recorded"}
            </p>
          )}
          {included && old?.unit && old.unit !== current?.unit && (
            <p className="font-medium text-destructive">
              Unit changed. Verify the value before saving. No conversion was applied.
            </p>
          )}
        </li>
      );
    })
    .filter(Boolean);
  if (!changes.length) return null;
  return (
    <section className="rounded-md border bg-muted/30 p-3 text-sm" aria-label="Parameter changes">
      <h4 className="font-medium">Parameter changes ({changes.length})</h4>
      <ul className="max-h-64 divide-y overflow-y-auto whitespace-pre-wrap break-words">
        {changes}
      </ul>
    </section>
  );
}
