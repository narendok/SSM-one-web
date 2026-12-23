import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { RevisionParameterLabel } from "@/components/sales/RevisionParameterLabel";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { readProjectApprovedBaselineSource } from "@/lib/project-approved-baseline.functions";

export function ProjectApprovedBaseline({
  projectId,
  actorId,
}: {
  projectId: string;
  actorId: string;
}) {
  const read = useServerFn(readProjectApprovedBaselineSource);
  const query = useQuery({
    queryKey: ["project-approved-baseline", actorId, projectId],
    queryFn: () => read({ data: { projectId } }),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.isError) return <p role="alert">The approved project source could not be loaded.</p>;
  if (!query.isFetchedAfterMount || !query.data) return null;
  const source = query.data;
  const scope = source.signed_scope;
  const sections = [
    ["Requirement summary", scope?.requirementSummary],
    ["Development scope", scope?.developmentScope],
    ["Power and units", scope?.powerAndUnits],
    ["Interfaces", scope?.interfaces],
    ["Connectivity and GNSS", scope?.connectivityAndGnss],
    ["Environment and IP rating", scope?.environmentAndIp],
    ["Requested standards", scope?.requestedStandards],
    ["Exclusions", scope?.exclusions],
  ].filter(([, value]) => value?.trim());
  const fields = [
    [
      "Approved baseline",
      `${source.baseline_number} · requirement revision ${source.requirement_revision}`,
    ],
    ["PRS source", `${source.specification_number} · revision ${source.specification_revision}`],
    [
      "Sales source",
      [source.enquiry_number, source.opportunity_number].filter(Boolean).join(" · "),
    ],
    ["Client sign-off", new Date(source.signed_at).toLocaleDateString()],
    [
      "Project start",
      `${source.start_decision === "DIRECT_PILOT" ? "Direct Pilot" : "Research/POC"} · ${new Date(source.started_at).toLocaleDateString()}`,
    ],
    [
      "Approved scope",
      `${source.workstreams.join(", ")} · ${source.parameter_count} selected parameters`,
    ],
  ];

  return (
    <Card className="space-y-2 p-4">
      <h3 className="text-sm font-semibold">Approved project source</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <PermissionGate permission="sales.view">
        <Link className="text-sm font-medium text-primary underline underline-offset-4"
          to="/sales/enquiries" search={{ fromProject: projectId }}>
          Open Sales opportunity
        </Link>
      </PermissionGate>
      {sections.length > 0 && (
        <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">Signed PRS scope</summary>
          <dl className="mt-3 space-y-3 text-sm">
            {sections.map(([label, value]) => (
              <div key={label}>
                <dt className="font-medium">{label}</dt>
                <dd className="whitespace-pre-wrap break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {source.signed_parameters.length > 0 && (
        <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">Signed PRS parameters</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded border">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">
                Signed parameters from the approved PRS revision
              </caption>
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th scope="col" className="w-2/5 p-2">
                    Parameter
                  </th>
                  <th scope="col" className="p-2">
                    Approved value
                  </th>
                </tr>
              </thead>
              <tbody>
                {source.signed_parameters.map((row, index) => (
                  <tr key={`${row.id}:${index}`} className="border-t">
                    <th scope="row" className="p-2 text-left align-top font-medium">
                      <RevisionParameterLabel row={row} />
                    </th>
                    <td className="whitespace-pre-wrap break-words p-2">{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Card>
  );
}
