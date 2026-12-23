import { invalidGuidedSelection, readEnquiryGuidedParameters } from "@/lib/guided-requirement-bridge";
import type { SalesEnquiry } from "@/lib/sales";
import { Button } from "@/components/ui/button";

export type EnquiryComparisonProps = {
  sourceEnquiry?: Pick<SalesEnquiry, "id" | "enquiry_number" | "requirement_summary">;
  onOpenSourceEnquiry?: () => void;
};

export function EnquiryComparison({ sourceEnquiry, onOpenSourceEnquiry, rows }: EnquiryComparisonProps & {
  rows?: readonly { id: string; value: string }[] | null;
}) {
  if (!sourceEnquiry) return null;
  const text = sourceEnquiry.requirement_summary;
  const before = new Map(readEnquiryGuidedParameters(text).map(row => [row.id, row.value]));
  const after = new Map(rows?.map(row => [row.id, row.value]));
  const changes = [...new Set([...before.keys(), ...after.keys()])]
    .filter(id => before.get(id) !== after.get(id));
  return (
    <section aria-label="Enquiry comparison" className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Source enquiry · {sourceEnquiry.enquiry_number}</h3>
        {onOpenSourceEnquiry && <Button type="button" size="sm" variant="outline" onClick={onOpenSourceEnquiry}>
          Open source enquiry
        </Button>}
      </div>
      {invalidGuidedSelection(text) || !before.size || !rows ? (
        <p>Cannot compare selected parameters. Review the original enquiry and specification.</p>
      ) : changes.length ? (
        <details>
          <summary className="cursor-pointer">Parameter differences · {changes.length}</summary>
          <ul className="divide-y">
            {changes.map(id => (
              <li key={id} className="space-y-1 break-words py-2">
                <strong>{id} · {!after.has(id) ? "Removed" : !before.has(id) ? "Added" : "Changed"}</strong>
                <p>Enquiry · {before.get(id) ?? "Not selected"}</p>
                <p>Specification · {after.get(id) ?? "Not selected"}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : <p>All {before.size} selected values match the enquiry.</p>}
    </section>
  );
}
