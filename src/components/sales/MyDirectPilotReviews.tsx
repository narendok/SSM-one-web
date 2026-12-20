import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  listMyDirectPilotReviews,
  recordMyDirectPilotReview,
} from "@/lib/sales-project-start.functions";

type Review = Awaited<ReturnType<typeof listMyDirectPilotReviews>>[number];

export function MyDirectPilotReviews({ actorId }: { actorId: string }) {
  const read = useServerFn(listMyDirectPilotReviews);
  const client = useQueryClient();
  const key = ["my-direct-pilot-reviews", actorId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => read({ data: undefined }),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.isError) return <p role="alert">Assigned Direct Pilot reviews could not be loaded.</p>;
  if (!query.isFetchedAfterMount || !query.data?.length) return null;
  return (
    <section className="space-y-3 rounded-md border p-4" aria-label="My Direct Pilot reviews">
      <h2 className="font-semibold">My Direct Pilot reviews</h2>
      {query.data.map((review) => (
        <PilotReview
          key={`${review.baseline_id}:${review.department_id}`}
          review={review}
          onSaved={async () => {
            await Promise.all([
              client.invalidateQueries({ queryKey: key, exact: true }),
              client.invalidateQueries({ queryKey: ["sales-direct-pilot"] }),
            ]);
          }}
        />
      ))}
    </section>
  );
}

function PilotReview({ review, onSaved }: { review: Review; onSaved: () => Promise<void> }) {
  const record = useServerFn(recordMyDirectPilotReview);
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const submission = useMutation({
    mutationFn: () =>
      record({
        data: {
          baselineId: review.baseline_id,
          departmentId: review.department_id,
          evidenceReference: evidence.trim(),
          justification: reason.trim(),
        },
      }),
    onSuccess: onSaved,
  });
  const valid = confirmed && evidence.trim().length >= 3 && reason.trim().length >= 10;

  return (
    <article className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-medium">{review.requirement_title}</h3>
      <p className="text-sm text-muted-foreground">
        {review.baseline_number} · {review.department_name}
      </p>
      {review.reviewed_at || submission.isSuccess ? (
        <div className="space-y-1 text-sm">
          <p role="status">Direct Pilot decision recorded</p>
          <p>{review.evidence_reference ?? evidence}</p>
          <p className="whitespace-pre-wrap">{review.justification ?? reason}</p>
        </div>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !submission.isPending) submission.mutate();
          }}
        >
          <label className="grid gap-1 text-sm">
            Evidence reference
            <Input
              value={evidence}
              maxLength={1000}
              disabled={submission.isPending}
              onChange={(event) => setEvidence(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Why Research/POC can be skipped
            <Textarea
              value={reason}
              maxLength={4000}
              disabled={submission.isPending}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={submission.isPending}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I reviewed this baseline and recommend Direct Pilot for my department.
          </label>
          <Button type="submit" size="sm" disabled={!valid || submission.isPending}>
            {submission.isPending ? "Recording…" : "Record Direct Pilot decision"}
          </Button>
          {submission.isError && (
            <p role="alert" className="text-sm">
              {submission.error.message}
            </p>
          )}
        </form>
      )}
    </article>
  );
}
