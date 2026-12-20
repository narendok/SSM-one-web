import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listMyProjectLifecycleWork } from "@/lib/project-stage-work.functions";

const labels = {
  OWNER_WORK: "Stage owner",
  REVIEW: "Review requested",
  ACCEPT_HANDOVER: "Handover approval",
};

export function MyLifecycleWork({ actorId }: { actorId: string }) {
  const read = useServerFn(listMyProjectLifecycleWork);
  const query = useQuery({
    queryKey: ["my-project-lifecycle-work", actorId],
    queryFn: () => read({ data: undefined }),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.isError) return <p role="alert">Assigned lifecycle work could not be loaded.</p>;
  if (!query.isFetchedAfterMount || !query.data?.length) return null;

  return (
    <section className="space-y-2 rounded-md border p-4" aria-label="My lifecycle work">
      <h2 className="font-semibold">My lifecycle work</h2>
      <ul className="divide-y">
        {query.data.map((row) => (
          <li
            key={row.stage_record_id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">
                {row.stage_code} · {row.stage_title}
              </p>
              <p className="text-sm text-muted-foreground">
                {row.project_name} · {row.stage_status.replaceAll("_", " ")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{labels[row.action]}</Badge>
              <Button asChild type="button" size="sm" variant="outline">
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: row.project_id }}
                  search={{ tab: "lifecycle" }}
                  hash={`stage-${row.stage_record_id}`}
                >
                  Open stage
                </Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
