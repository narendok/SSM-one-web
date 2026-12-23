import { RevisionParameterLabel } from "@/components/sales/RevisionParameterLabel";
import { Button } from "@/components/ui/button";
import type { MasterSpecificationDraft } from "@/lib/master-specification";
import { useState } from "react";

export function CustomerBaselineDrafts({
  reference,
  source,
  issued = false,
  rowAction,
}: {
  reference: string;
  source: {
    [
      K in
        | "requirementSummary"
        | "developmentScope"
        | "powerAndUnits"
        | "interfaces"
        | "connectivityAndGnss"
        | "environmentAndIp"
        | "requestedStandards"
        | "exclusions"
    ]: string | null;
  } & Pick<MasterSpecificationDraft, "guidedParameters"> & Partial<Pick<MasterSpecificationDraft, "volumes" | "schedule">>;
  issued?: boolean;
  rowAction?: (index: number) => React.ReactNode;
}) {
  const [draft, setDraft] = useState<"PRS" | "DVP">("PRS");
  const rows = source.guidedParameters ?? [];
  const [previewReference, setPreviewReference] = useState<string | null>(null);
  const clientPreview = !issued && previewReference === reference;
  const estimates = [
    ["Volumes", source.volumes],
    ["Schedule", source.schedule],
  ].filter(([, value]) => value !== undefined);

  return (
    <section
      className="mt-4 space-y-3 rounded-md border p-3"
      aria-label={issued ? "Issued baseline review" : "Customer baseline drafts"}
    >
      <div>
        <h3 className="font-medium">
          {issued ? "Issued PRS and DVP" : "Customer baseline drafts"}
        </h3>
        <p className="text-sm text-muted-foreground">
          {reference} · {issued ? "Client review" : clientPreview ? "Client scope preview" : "Internal review"}
        </p>
      </div>
      {!issued && (
        <div className="space-y-2">
          <Button type="button" variant="outline" size="sm" aria-pressed={clientPreview}
            onClick={() => setPreviewReference(clientPreview ? null : reference)}>
            {clientPreview ? "Back to internal review" : "Preview client scope"}
          </Button>
          {clientPreview && <p className="text-xs text-muted-foreground">
            Preview of the selected revision only. Nothing has been sent. Check the free-text fields for internal notes before issuing.
          </p>}
          {!clientPreview && estimates.length > 0 && (
            <aside aria-label="Internal Sales estimates" className="rounded-md bg-muted p-3 text-sm">
              <h4 className="font-medium">Internal Sales estimates</h4>
              <p className="text-xs text-muted-foreground">These two fields are excluded from client sign-off.</p>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                {estimates.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="font-medium">{label}</dt>
                    <dd className="whitespace-pre-wrap break-words">{value?.trim() || "To be confirmed"}</dd>
                  </div>
                ))}
              </dl>
            </aside>
          )}
        </div>
      )}
      <div className="flex gap-2" role="group" aria-label="Review draft">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={draft === "PRS"}
          onClick={() => setDraft("PRS")}
        >
          PRS preview
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={draft === "DVP"}
          onClick={() => setDraft("DVP")}
        >
          DVP preview
        </Button>
      </div>
      {draft === "PRS" ? (
        <>
          <h4 className="text-sm font-medium">Product Requirements Specification</h4>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {[
              ["Requirements", source.requirementSummary],
              ["Scope", source.developmentScope],
              ["Power and units", source.powerAndUnits],
              ["Interfaces", source.interfaces],
              ["Connectivity and GNSS", source.connectivityAndGnss],
              ["Environment and IP", source.environmentAndIp],
              ["Requested standards", source.requestedStandards],
              ["Exclusions", source.exclusions],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="font-medium">{label}</dt>
                <dd className="whitespace-pre-wrap break-words text-muted-foreground">
                  {value ?? "To be confirmed"}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <>
          <h4 className="text-sm font-medium">Design Verification Plan</h4>
          <p className="text-sm text-muted-foreground">
            Define the verification method, acceptance criteria and samples for the applicable
            requirements during engineering review.
          </p>
        </>
      )}
      {rows.length ? (
        <div className="max-h-72 overflow-auto rounded border">
          <table className="w-full table-fixed text-left text-sm [&_td]:align-top">
            <caption className="sr-only">Selected parameters from {reference}</caption>
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th scope="col" className="w-2/5 p-2">
                  Parameter
                </th>
                <th scope="col" className="p-2">
                  Selected value
                </th>
                {draft === "DVP" && (
                  <th scope="col" className="p-2">
                    Verification
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.id}:${index}`} className="border-t">
                  <th scope="row" className="p-2 font-medium">
                    <RevisionParameterLabel row={row} />
                    {rowAction?.(index)}
                  </th>
                  <td className="whitespace-pre-wrap break-words p-2">{row.value}</td>
                  {draft === "DVP" && <td className="p-2 text-muted-foreground">To be planned</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No parameter rows were saved on this revision.
        </p>
      )}
    </section>
  );
}
