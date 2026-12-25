import type { SubmittedAnswerSource } from "@/lib/master-specification";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import type { CustomerRequirement } from "@/lib/sales";
import type { RevisionParameter } from "@/lib/revision-parameter";
import labels from "./intake-labels.json";

export function SubmittedAnswerImport({
  actor,
  requirements,
  existing,
  load,
  disabled,
  onAdd,
  onReplace,
  original,
}: {
  actor: string;
  requirements: CustomerRequirement[];
  existing: { id: string; value: string; included: boolean }[];
  load: (
    item: CustomerRequirement,
    revision: number,
  ) => Promise<{ rows: RevisionParameter[]; masterRevision?: number }>;
  disabled: boolean;
  original: RevisionParameter[];
  onReplace: (id: string, value: string, source: string, pin: SubmittedAnswerSource) => void;
  onAdd: (
    rows: { id: string; value: string }[],
    source: string,
    pin: SubmittedAnswerSource,
  ) => void;
}) {
  const [selection, setSelection] = useState("");
  const key = (r: CustomerRequirement) =>
    JSON.stringify([actor, r.customer_id, r.opportunity_id, r.id, r.current_revision]);
  const submitted = requirements.filter((r) => r.status === "submitted" && r.current_revision > 0);
  const item = submitted.find((r) => key(r) === selection);
  const query = useQuery({
    queryKey: [
      "sales-client-requirement-rows",
      actor,
      item?.customer_id,
      item?.opportunity_id,
      item?.id,
      item?.current_revision,
    ],
    enabled: !!item,
    queryFn: () => load(item!, item!.current_revision),
  });
  if (!submitted.length) return null;
  const known = new Map(existing.map((row) => [row.id, row]));
  const differences = (query.data?.rows ?? []).flatMap((customer) => {
    const draft = known.get(customer.id);
    return draft && (!draft.included || draft.value.trim() !== customer.value)
      ? [{ customer, draft }]
      : [];
  });
  const matchesCatalogue = (row: RevisionParameter) => {
    const entry = Object.hasOwn(labels, row.id) ? labels[row.id as keyof typeof labels] : undefined;
    return !!entry && entry.name === row.question && entry.unit === row.unit;
  };
  const previous = new Map(original.map((row) => [row.id, row]));
  const mayReplace = (row: RevisionParameter) => {
    const saved = previous.get(row.id);
    return (
      matchesCatalogue(row) &&
      (!saved || (saved.question === row.question && saved.unit === row.unit))
    );
  };
  const missing = (query.data?.rows ?? []).filter((row) => !known.has(row.id));
  const additions = missing.filter(matchesCatalogue);
  const review = missing.filter((row) => !additions.includes(row));
  return (
    <section className="space-y-2 rounded-md border p-3 text-sm">
      <label className="block">
        Customer answers for this specification
        <select
          className="mt-1 block w-full rounded border bg-background p-2"
          disabled={disabled}
          value={item ? selection : ""}
          onChange={(e) => setSelection(e.target.value)}
        >
          <option value="">Select a submitted revision</option>
          {submitted.map((r) => (
            <option key={key(r)} value={key(r)}>
              {r.requirement_number} · Rev {r.current_revision} · {r.title}
            </option>
          ))}
        </select>
      </label>
      {item &&
        (query.isError ? (
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            Retry submitted answers
          </Button>
        ) : query.isPending ? (
          <p role="status">Loading submitted answers…</p>
        ) : query.data.masterRevision ? (
          <p>Sales handoff already references a Master Specification. Review its source instead.</p>
        ) : (
          <>
            <p>
              {query.data.rows.length - missing.length} existing or excluded rows will stay
              unchanged.
            </p>
            {differences.length > 0 && (
              <details className="rounded border p-2">
                <summary>Review existing answers ({differences.length})</summary>
                <ul className="max-h-64 divide-y overflow-auto">
                  {differences.map(({ customer, draft }) => (
                    <li
                      key={customer.id}
                      className="space-y-1 whitespace-pre-wrap break-words py-2"
                    >
                      <strong>
                        {customer.id} · {customer.question ?? "Question not recorded"}
                      </strong>
                      <p>
                        Draft · {draft.value || "Blank"}
                        {draft.included ? "" : " (excluded)"}
                      </p>
                      <p>
                        Customer · {customer.value} · {customer.unit ?? "Unit not recorded"}
                      </p>
                      {draft.included &&
                        (mayReplace(customer) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={disabled || query.isFetching}
                            onClick={() =>
                              onReplace(
                                customer.id,
                                customer.value,
                                "Reviewed " +
                                  item.requirement_number +
                                  " rev " +
                                  item.current_revision,
                                { requirementId: item.id, revision: item.current_revision },
                              )
                            }
                          >
                            Use customer answer for {customer.id}
                          </Button>
                        ) : (
                          <p>Check saved question and unit before editing this answer.</p>
                        ))}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {review.length > 0 && (
              <p className="break-words">
                Check question and unit manually · {review.map((r) => r.id).join(", ")}
              </p>
            )}
            <ul className="max-h-52 divide-y overflow-auto">
              {additions.map((row) => (
                <li className="break-words py-1" key={row.id}>
                  {row.id} · {row.question} · {row.value} · {row.unit}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              disabled={
                disabled ||
                query.isFetching ||
                !additions.length ||
                existing.length + additions.length > 1000
              }
              onClick={() =>
                onAdd(
                  additions.map(({ id, value }) => ({ id, value })),
                  "Reviewed " + item.requirement_number + " rev " + item.current_revision,
                  { requirementId: item.id, revision: item.current_revision },
                )
              }
            >
              Add missing answers ({additions.length})
            </Button>
          </>
        ))}
    </section>
  );
}
