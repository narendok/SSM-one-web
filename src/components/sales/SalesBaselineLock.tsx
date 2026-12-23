import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  lockSignedBaseline,
  readSignedBaselineRequirements,
} from "@/lib/sales-client-baseline.functions";
import type { CustomerRequirement } from "@/lib/sales";

type Requirement = Pick<
  CustomerRequirement,
  "id" | "title" | "requirement_number" | "current_revision"
>;

export function SalesBaselineLock({
  actorId,
  opportunityId,
  versionId,
  requirements,
  readOnly = false,
}: {
  actorId: string;
  opportunityId: string;
  versionId: string;
  requirements: Requirement[];
  readOnly?: boolean;
}) {
  const read = useServerFn(readSignedBaselineRequirements);
  const client = useQueryClient();
  const queryKey = ["sales-baseline-lock", actorId, opportunityId, versionId] as const;
  const result = useQuery({
    queryKey,
    queryFn: () => read({ data: { opportunityId, versionId } }),
    retry: false,
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  if (readOnly) {
    if (result.isError) return (
      <div role="alert">Baseline checks unavailable. <Button type="button" size="sm" variant="outline" onClick={() => void result.refetch()}>Retry checks</Button></div>
    );
    if (!result.isFetchedAfterMount) return <p role="status">Checking current requirement revisions…</p>;
    return (
      <section aria-label="Requirement checks" className="mt-3 space-y-2 text-sm">
        {requirements.map((requirement) => {
          const matches = result.data?.filter(row => row.requirement_id === requirement.id &&
            row.revision_number === requirement.current_revision);
          const row = matches?.length === 1 ? matches[0] : null;
          return (
            <div key={requirement.id} className="border-t pt-2">
              <p className="font-medium">{requirement.requirement_number} · revision {requirement.current_revision}</p>
              {!row ? <p>Baseline checks unverified for this revision.</p>
                : row.blockers.length ? (
                  <ul className="list-disc pl-5">
                    {row.blockers.map((message, index) => <li key={index}>{message}</li>)}
                  </ul>
                ) : <p>{row.baseline_id ? "Baseline locked" : "No blockers reported. Review and lock in Customer inputs."}</p>}
            </div>
          );
        })}
      </section>
    );
  }
  if (result.isError) return <p role="alert">Baseline lock status could not be loaded.</p>;
  if (!result.isFetchedAfterMount || !result.data?.length) return null;

  return (
    <section className="mt-4 space-y-2 rounded-md border p-3" aria-label="Baseline lock">
      <h3 className="font-medium">Baseline lock</h3>
      <p className="text-sm text-muted-foreground">
        Lock the signed scope after feasibility and commercial review.
      </p>
      {result.data.map((row) => {
        const requirement = requirements.find(
          (item) => item.id === row.requirement_id && item.current_revision === row.revision_number,
        );
        return (
          requirement && (
            <BaselineLockRow
              key={`${row.requirement_id}:${row.revision_number}`}
              requirement={requirement}
              versionId={versionId}
              locked={Boolean(row.baseline_id)}
              blockers={row.blockers}
              onLocked={(baselineId) => {
                client.setQueryData<typeof result.data>(queryKey, (rows) =>
                  rows?.map((item) =>
                    item.requirement_id === row.requirement_id && item.revision_number === row.revision_number
                      ? { ...item, baseline_id: baselineId }
                      : item,
                  ),
                );
                void client.invalidateQueries({ queryKey: ["sales_overview"] });
              }}
            />
          )
        );
      })}
    </section>
  );
}

function BaselineLockRow({
  requirement,
  versionId,
  locked,
  blockers,
  onLocked,
}: {
  requirement: Requirement;
  versionId: string;
  locked: boolean;
  blockers: string[];
  onLocked: (baselineId: string) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const requestKey = useRef<string | null>(null);
  const lock = useServerFn(lockSignedBaseline);
  const mutation = useMutation({
    mutationFn: (key: string) =>
      lock({
        data: {
          requirementId: requirement.id,
          requirementRevision: requirement.current_revision,
          versionId,
          requestKey: key,
        },
      }),
    onSuccess: onLocked,
  });
  return (
    <div className="space-y-2 border-t py-2">
      <p className="text-sm">
        {requirement.requirement_number} · {requirement.title}
      </p>
      {locked || mutation.isSuccess ? (
        <p role="status" className="text-sm">
          Baseline locked
        </p>
      ) : blockers.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={mutation.isPending}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Lock the signed scope for this requirement.
          </label>
          <Button
            type="button"
            size="sm"
            disabled={!confirmed || mutation.isPending}
            onClick={() => {
              requestKey.current ??= crypto.randomUUID();
              mutation.mutate(requestKey.current);
            }}
          >
            {mutation.isPending ? "Locking…" : "Lock baseline"}
          </Button>
          {mutation.isError && (
            <p role="alert" className="text-sm">
              {mutation.error.message}
            </p>
          )}
        </>
      )}
    </div>
  );
}
