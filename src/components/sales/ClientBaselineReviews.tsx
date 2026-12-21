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
        <ClientBaselineReview key={review.id + ":" + review.specification_version_id} review={review} queryKey={queryKey} />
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
  return (
    <article className="space-y-3 rounded-md border p-4">
      <CustomerBaselineDrafts
        reference={review.specification_reference}
        source={review.review_scope}
        issued
      />
      {signedAt ? (
        <p role="status" className="text-sm">
          Signed on {new Date(signedAt).toLocaleString()}
        </p>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={mutation.isPending}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I approve the selected scope for {review.specification_reference}.
          </label>
          <Button
            type="button"
            disabled={!confirmed || mutation.isPending}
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
