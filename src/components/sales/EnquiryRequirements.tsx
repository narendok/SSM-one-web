import { useState } from "react";
import { readEnquiryGuidedParameters } from "@/lib/guided-requirement-bridge";
import { Input } from "@/components/ui/input";
import labels from "./intake-labels.json";

function lookup(id: string) {
  return Object.hasOwn(labels, id) ? labels[id as keyof typeof labels] : undefined;
}

export function ParameterLabel({ id }: { id: string }) {
  const entry = lookup(id);
  return (
    <span className="block break-words">
      <span className="block text-xs text-muted-foreground">
        <span>{id}</span> · {entry?.cat ?? "Unmapped"}
      </span>
      {entry?.name ?? "Check original requirement"}
      {entry && (
        <span className="block text-xs text-muted-foreground">Catalogue unit · {entry.unit}</span>
      )}
    </span>
  );
}

export function EnquiryRequirements({ summary, onReview }: {
  summary: string;
  onReview?: (id: string, value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const rows = readEnquiryGuidedParameters(summary);
  const source = <p className="whitespace-pre-wrap break-words text-muted-foreground">{summary}</p>;
  if (!rows.length)
    return (
      <>
        {/^Selected Master Parameters/m.test(summary) && (
          <p role="alert">
            The parameter list needs review. Check the original text before starting a proposal.
          </p>
        )}
        {source}
      </>
    );
  const term = search.trim().toLowerCase();
  const filtered = rows.filter(({ id, value }) => {
    const entry = lookup(id);
    return [id, value, entry?.name, entry?.cat, entry?.unit].join(" ").toLowerCase().includes(term);
  });
  const visible = new Set(filtered.map(row => row.id));
  const context = summary
    .replace(/^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m, "")
    .trim();
  return (
    <section className="space-y-3" aria-label={onReview ? "Draft enquiry requirements" : "Saved enquiry requirements"}>
      {!onReview && context && <p className="whitespace-pre-wrap break-words">{context}</p>}
      <p className="text-xs text-muted-foreground">
        {onReview ? "Review and edit these draft values before saving." : "Saved selections with current catalogue labels."} Customer agreement is recorded in the PRS
        review.
      </p>
      <Input
        type="search"
        placeholder="Find ID, question, category or value"
        aria-label="Filter requirements"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <p role="status">
        {filtered.length} of {rows.length} selected parameters
      </p>
      <div className="max-h-72 overflow-auto rounded-md border">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th scope="col" className="w-3/5 p-2">
                Parameter
              </th>
              <th scope="col" className="p-2">
                {onReview ? "Selected value" : "Saved value"}
              </th>
            </tr>
          </thead>
          <tbody>
            {/* Keep filtered inputs mounted so form submission includes every answer. */}
            {(onReview ? rows : filtered).map(({ id, value }) => (
              <tr key={id} hidden={!visible.has(id)} className="border-t align-top">
                <th scope="row" className="p-2 font-medium">
                  <ParameterLabel id={id} />
                </th>
                <td className="whitespace-pre-wrap break-words p-2">
                  {onReview ? (
                    <Input name={"review-" + id} aria-label={"Review " + id}
                      key={id + ":" + value} defaultValue={value} maxLength={2000}
                      onBlur={event => onReview(id, event.target.value)} />
                  ) : value}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!onReview && <details>
        <summary className="cursor-pointer">Original enquiry text</summary>
        {source}
      </details>}
    </section>
  );
}
