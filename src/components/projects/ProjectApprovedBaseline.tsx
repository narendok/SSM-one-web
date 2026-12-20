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
    </Card>
  );
}
