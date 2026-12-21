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

export function EnquiryRequirements({ summary }: { summary: string }) {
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
  const context = summary
    .replace(/^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m, "")
    .trim();
  return (
    <section className="space-y-3" aria-label="Saved enquiry requirements">
      {context && <p className="whitespace-pre-wrap break-words">{context}</p>}
      <p className="text-xs text-muted-foreground">
        Saved selections with current catalogue labels. Customer agreement is recorded in the PRS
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
                Saved value
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(({ id, value }) => (
              <tr key={id} className="border-t align-top">
                <th scope="row" className="p-2 font-medium">
                  <ParameterLabel id={id} />
                </th>
                <td className="whitespace-pre-wrap break-words p-2">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer">Original enquiry text</summary>
        {source}
      </details>
    </section>
  );
}
