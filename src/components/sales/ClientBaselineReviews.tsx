import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CustomerBaselineDrafts } from "@/components/sales/CustomerBaselineDrafts";
import {
  readClientBaselineReviews,
  signClientBaselineReview,
} from "@/lib/sales-client-baseline.functions";

type Review = NonNullable<Awaited<ReturnType<typeof readClientBaselineReviews>>>[number];

export function ClientBaselineReviews({ actorId }: { actorId: string }) {
  const read = useServerFn(readClientBaselineReviews);
  const queryKey = ["client-baseline-reviews", actorId] as const;
  const result = useQuery({
    queryKey,
    queryFn: () => read({ data: undefined }),
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });

  if (result.isError) {
    return (
      <div role="alert" className="space-y-2">
        <p>Baseline reviews could not be loaded.</p>
        <Button type="button" variant="outline" size="sm" disabled={result.isFetching} onClick={() => void result.refetch()}>
          {result.isFetching ? "Loading reviews…" : "Retry loading reviews"}
        </Button>
      </div>
    );
  }
  if (result.isPending) return <p role="status">Loading baseline reviews…</p>;
  if (!result.isFetchedAfterMount || !result.data?.length) return null;

  return (
    <section className="space-y-3" aria-label="Baseline review requests">
      {result.data.map((review) => (
        <ClientBaselineReview key={JSON.stringify([actorId, review.id, review.specification_version_id, review.issued_at, review.review_scope])} review={review} queryKey={queryKey} />
      ))}
    </section>
  );
}

function ClientBaselineReview({
  review,
  queryKey,
}: {
  review: Review;
  queryKey: readonly ["client-baseline-reviews", string];
}) {
  const [confirmed, setConfirmed] = useState(false);
  const client = useQueryClient();
  const sign = useServerFn(signClientBaselineReview);
  const mutation = useMutation({
    mutationFn: () =>
      sign({
        data: { reviewId: review.id, versionId: review.specification_version_id },
      }),
    onSuccess: (signedAt) => {
      client.setQueryData<Review[]>(queryKey, (reviews) =>
        reviews?.map((item) =>
          item.id === review.id && item.specification_version_id === review.specification_version_id
            ? { ...item, signed_at: signedAt }
            : item,
        ),
      );
    },
  });

  const signedAt = review.signed_at ?? mutation.data;
  const [questions, setQuestions] = useState<Record<number, string>>({});
  const [copyState, setCopyState] = useState("");
  const rows = review.review_scope.guidedParameters;
  const pending = rows.flatMap((row, index) => questions[index] === undefined ? [] : [
    [row.id, row.question, row.value, row.unit && "Unit: " + row.unit, questions[index].trim() || "Needs clarification"].filter(Boolean).join(" · ")
  ]);
  const message = [review.specification_reference, ...pending].join("\n");
  function updateQuestion(index: number, value?: string) {
    setConfirmed(false);
    setCopyState("");
    setQuestions(previous => {
      const next = { ...previous };
      if (value === undefined) delete next[index];
      else next[index] = value;
      return next;
    });
  }
  return (
    <article className="space-y-3 rounded-md border p-4">
      <CustomerBaselineDrafts
        reference={review.specification_reference}
        source={review.review_scope}
        issued
        rowAction={signedAt ? undefined : index => (
          <div className="mt-2 space-y-1">
            {questions[index] !== undefined && <textarea
              className="w-full rounded border bg-background p-2 text-sm font-normal"
              aria-label={"Question for " + rows[index].id}
              placeholder="What needs to change?"
              value={questions[index]} maxLength={1000}
              onChange={event => updateQuestion(index, event.target.value)}
            />}
            <Button type="button" size="sm" variant="outline" disabled={mutation.isPending}
              aria-label={(questions[index] === undefined ? "Discuss " : "Clear question for ") + rows[index].id}
              onClick={() => updateQuestion(index, questions[index] === undefined ? "" : undefined)}>
              {questions[index] === undefined ? "Discuss" : "Clear question"}
            </Button>
          </div>
        )}
      />
      {signedAt ? (
        <p role="status" className="text-sm">
          Signed on {new Date(signedAt).toLocaleString()}
        </p>
      ) : (
        <div className="space-y-2">
          {pending.length > 0 && (
            <section aria-label="Questions for Sales" className="space-y-2 rounded border p-3 text-sm">
              <h4 className="font-medium">Questions for Sales · {pending.length}</h4>
              <p>Copy these questions and share them with Sales. They are not sent or saved here.
                Clear questions only after review, then confirm the revision you agree to.</p>
              <textarea readOnly aria-label="Discussion summary" value={message}
                className="w-full rounded border bg-background p-2" rows={4} />
              <Button type="button" variant="outline" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message);
                  setCopyState(message);
                } catch { setCopyState("failed"); }
              }}>Copy questions</Button>
              {copyState === message && <p role="status">Questions copied.</p>}
              {copyState === "failed" && <p role="status">Select and copy the summary manually.</p>}
            </section>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={mutation.isPending || pending.length > 0}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I approve the selected scope for {review.specification_reference}.
          </label>
          <Button
            type="button"
            disabled={!confirmed || mutation.isPending || pending.length > 0}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Signing…" : "Sign this revision"}
          </Button>
          {mutation.isError && (
            <p className="text-sm" role="alert">
              {mutation.error.message}
            </p>
          )}
        </div>
      )}
    </article>
  );
}
