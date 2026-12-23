import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  listMyFeasibilityReviews,
  resolveMyFeasibilityConditions,
  submitMyFeasibilityReview,
} from "@/lib/my-feasibility-reviews.functions";
import type { ScopedFeasibilityResponse } from "@/lib/feasibility-response-save";

type Review = Awaited<ReturnType<typeof listMyFeasibilityReviews>>[number];
const verdicts = ["feasible", "feasible_with_conditions", "not_feasible"] as const;

export function MyFeasibilityReviews({ actorId }: { actorId: string }) {
  const read = useServerFn(listMyFeasibilityReviews);
  const client = useQueryClient();
  const key = ["my-feasibility-reviews", actorId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => read({ data: undefined }),
    refetchOnMount: "always",
    retry: false,
  });
  if (query.isError) return <p role="alert">Assigned feasibility reviews could not be loaded. <Button variant="link" onClick={() => void query.refetch()}>Retry</Button></p>;
  if (!query.isFetchedAfterMount || !query.data?.length) return null;
  return (
    <section aria-label="My feasibility reviews" className="space-y-3 rounded-md border p-4">
      <h2 className="font-semibold">My feasibility reviews</h2>
      {query.data.map((review) => (
        review.source_current ? <ReviewForm
          key={JSON.stringify([actorId, review.review_id, review.source_revision_id, review.master_specification_version_id])}
          review={review}
          onSaved={async () => {
            await Promise.all([
              client.invalidateQueries({ queryKey: key, exact: true }),
              client.invalidateQueries({ queryKey: ["sales_overview"] }),
            ]);
          }}
        /> : (
          <article key={review.review_id} className="space-y-1 border-t pt-3 text-sm">
            <h3 className="font-medium">{review.department_name} · Earlier assignment · Read only</h3>
            <p>Requirement revision {review.source_revision_number} · Master Specification revision {review.specification_version_number}</p>
            <p>Recorded status: {review.status.replaceAll("_", " ")}</p>
            <p className="text-muted-foreground">The requirement or specification changed. Check with Sales for a current assignment before responding.</p>
          </article>
        )
      ))}
    </section>
  );
}

function ReviewForm({ review, onSaved }: { review: Review; onSaved: () => Promise<void> }) {
  const save = useServerFn(submitMyFeasibilityReview);
  const resolve = useServerFn(resolveMyFeasibilityConditions);
  const [note, setNote] = useState("");
  const resolution = useMutation({
    mutationFn: () =>
      resolve({
        data: {
          reviewId: review.review_id,
          sourceRevisionId: review.source_revision_id,
          masterVersionId: review.master_specification_version_id,
          resolution: note,
        },
      }),
    onSuccess: onSaved,
  });
  const resolved = review.resolution ?? resolution.data;
  const request = useRef<ScopedFeasibilityResponse | null>(null);
  const [verdict, setVerdict] = useState<(typeof verdicts)[number] | "">("");
  const [findings, setFindings] = useState("");
  const [assumptions, setAssumptions] = useState("");
  const [risks, setRisks] = useState("");
  const response = useMutation({
    mutationFn: (data: ScopedFeasibilityResponse) => save({ data }),
    onSuccess: onSaved,
  });
  const open = ["pending", "in_review"].includes(review.status);
  const needsCondition = verdict === "feasible_with_conditions" && !assumptions.trim() && !risks.trim();
  const valid = verdict && findings.trim() && !needsCondition;

  return (
    <article className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-medium">
        {review.requirement_title} · {review.department_name}
      </h3>
      <p className="text-sm text-muted-foreground">
        Requirement revision {review.source_revision_number} · Master Specification revision{" "}
        {review.specification_version_number}
      </p>
      <div className="space-y-1 rounded-md bg-muted p-3 text-sm">
        <p className="font-medium">Assigned scope</p>
        {review.workstreams?.length ? <p>{review.workstreams.join(" · ")}</p> : null}
        <p className="max-h-48 overflow-auto whitespace-pre-wrap break-words">
          {review.requirement_summary?.trim() || "Summary unavailable. Confirm the assigned revision with Sales before responding."}
        </p>
      </div>
      {!open || response.isSuccess ? (
        <dl className="space-y-1 text-sm">
          <div>
            <dt className="font-medium">Verdict</dt>
            <dd>{(open ? verdict : review.status).replaceAll("_", " ")}</dd>
          </div>
          <div>
            <dt className="font-medium">Findings</dt>
            <dd className="whitespace-pre-wrap">{open ? findings : review.findings}</dd>
          </div>
          <div>
            <dt className="font-medium">Conditions</dt>
            <dd className="whitespace-pre-wrap">
              {(open ? assumptions : review.assumptions) || "None recorded"}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Risks</dt>
            <dd className="whitespace-pre-wrap">
              {(open ? risks : review.risks) || "None recorded"}
            </dd>
          </div>
          {review.status === "feasible_with_conditions" && !review.assumptions?.trim() && !review.risks?.trim() && (
            <div><dt>Incomplete review</dt><dd role="alert">Ask Sales for a new review. No condition or risk was recorded.</dd></div>
          )}
          {review.status === "feasible_with_conditions" &&
            (review.assumptions?.trim() || review.risks?.trim()) && (
              <div className="space-y-2">
                {resolved ? (
                  <>
                    <dt className="font-medium">Resolution</dt>
                    <dd className="whitespace-pre-wrap">{resolved}</dd>
                  </>
                ) : (
                  <>
                    <dt className="sr-only">Resolve conditions</dt>
                    <dd className="space-y-2">
                      <label className="grid gap-1 text-sm">
                        Resolution and verification evidence
                        <Textarea
                          value={note}
                          maxLength={12000}
                          disabled={resolution.isPending}
                          onChange={(event) => setNote(event.target.value)}
                        />
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        disabled={note.trim().length < 10 || resolution.isPending}
                        onClick={() => resolution.mutate()}
                      >
                        Resolve recorded conditions and risks
                      </Button>
                      {resolution.isError && <p role="alert">{resolution.error.message}</p>}
                    </dd>
                  </>
                )}
              </div>
            )}
        </dl>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!verdict || !valid || response.isPending) return;
            request.current ??= {
              reviewId: review.review_id,
              requirementId: review.requirement_id,
              sourceRevisionId: review.source_revision_id,
              masterSpecificationVersionId: review.master_specification_version_id,
              requestKey: crypto.randomUUID(),
              verdict,
              findings: findings.trim(),
              assumptions: assumptions.trim() || null,
              risks: risks.trim() || null,
            };
            response.mutate(request.current);
          }}
        >
          <fieldset className="space-y-2" disabled={Boolean(request.current)}>
            <label className="grid gap-1 text-sm">
              Verdict
              <select
                className="h-9 rounded border bg-background px-2"
                value={verdict}
                onChange={(event) =>
                  setVerdict(verdicts.find((item) => item === event.target.value) ?? "")
                }
              >
                <option value="">Select verdict</option>
                <option value="feasible">Feasible</option>
                <option value="feasible_with_conditions">Feasible with conditions</option>
                <option value="not_feasible">Not feasible</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Findings
              <Textarea
                value={findings}
                maxLength={12000}
                onChange={(event) => setFindings(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Conditions or assumptions
              <Textarea
                value={assumptions}
                maxLength={12000}
                onChange={(event) => setAssumptions(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Risks
              <Textarea
                value={risks}
                maxLength={12000}
                onChange={(event) => setRisks(event.target.value)}
              />
            </label>
            {needsCondition && <p role="status">Record a condition or risk before submitting this verdict.</p>}
          </fieldset>
          <Button type="submit" size="sm" disabled={!valid || response.isPending}>
            {response.isError ? "Retry response" : "Record feasibility response"}
          </Button>
          {response.isError && (
            <div className="space-y-2">
              <p role="alert" className="text-sm">
                {response.error.message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  request.current = null;
                  response.reset();
                }}
              >
                Edit response
              </Button>
            </div>
          )}
        </form>
      )}
    </article>
  );
}
