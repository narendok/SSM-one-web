import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  replySalesBaseline,
  issueSalesBaselineReview,
  readSalesBaselineReview,
} from "@/lib/sales-client-baseline.functions";

export function SalesBaselineReview({
  actorId,
  versionId,
}: {
  actorId: string;
  versionId: string;
}) {
  const [contactId, setContactId] = useState("");
  const read = useServerFn(readSalesBaselineReview);
  const issue = useServerFn(issueSalesBaselineReview);
  const client = useQueryClient();
  const key = ["sales-client-baseline", actorId, versionId] as const;
  const status = useQuery({
    queryKey: key,
    queryFn: () => read({ data: { versionId } }),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: () => issue({ data: { versionId, contactId } }),
    onSuccess: async () => {
      setContactId("");
      await Promise.all([
        client.invalidateQueries({ queryKey: key, exact: true }),
        client.invalidateQueries({ queryKey: ["sales-baseline-lock"] }),
      ]);
    },
  });

  if (status.isError) return <p role="alert">Client review status could not be loaded.</p>;
  if (!status.data) return null;
  const recipients = status.isError ? [] : (status.data?.recipients ?? []);
  const eligible = recipients.some((recipient) => recipient.id === contactId);

  return (
    <section className="mt-4 space-y-2 rounded-md border p-3" aria-label="Client sign-off">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Client sign-off</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={status.isFetching || mutation.isPending}
          onClick={() =>
            void Promise.all([
              status.refetch(),
              client.invalidateQueries({ queryKey: ["sales-baseline-lock"] }),
            ])
          }
        >
          {status.isFetching ? "Refreshing…" : "Refresh sign-off"}
        </Button>
      </div>
      {status.isError && <p role="alert">Client review status could not be loaded.</p>}
      {!status.isError &&
        status.data?.reviews.map((review) => (
          <div className="text-sm" key={review.id}>
            {review.contact_name} · {review.signed_at ? "Signed" : "Awaiting sign-off"}
            {review.signed_at && <> · {new Date(review.signed_at).toLocaleString()}</>}
            {review.discussions?.map((item) => (
              <div key={item.id} className="break-words whitespace-pre-wrap border-l-2 pl-2">
                {item.parameter} · {item.resolvedAt ? "Resolved by client" : "Open question"} ·{" "}
                {item.note}
                {item.reply ? (
                  <p>Sales · {item.reply}</p>
                ) : (
                  !item.resolvedAt &&
                  !review.signed_at && (
                    <SalesQuestionReply
                      key={JSON.stringify([actorId, versionId, review.id, item.id])}
                      actorId={actorId}
                      versionId={versionId}
                      reviewId={review.id}
                      questionId={item.id}
                      label={review.contact_name + " · " + item.parameter}
                    />
                  )
                )}
              </div>
            ))}
          </div>
        ))}
      {recipients.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">
            Authorized client contact
            <select
              className="h-9 rounded border bg-background px-2"
              value={contactId}
              onChange={(event) => setContactId(event.target.value)}
              disabled={mutation.isPending}
            >
              <option value="">Select contact</option>
              {recipients.map((recipient) => (
                <option key={recipient.id} value={recipient.id}>
                  {recipient.name} · {recipient.email}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            size="sm"
            disabled={!eligible || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Issuing…" : "Issue this revision for sign-off"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          There is no authorized client contact for this revision.
        </p>
      )}
      {mutation.isError && (
        <p role="alert" className="text-sm">
          {mutation.error.message}
        </p>
      )}
    </section>
  );
}

function SalesQuestionReply({
  actorId,
  versionId,
  reviewId,
  questionId,
  label,
}: {
  actorId: string;
  versionId: string;
  reviewId: string;
  questionId: string;
  label: string;
}) {
  const [reply, setReply] = useState("");
  const send = useServerFn(replySalesBaseline);
  const client = useQueryClient();
  const key = ["sales-client-baseline", actorId, versionId] as const;
  const action = useMutation({
    mutationFn: () => send({ data: { versionId, reviewId, questionId, reply: reply.trim() } }),
    onSuccess: async (discussions) => {
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<Awaited<ReturnType<typeof readSalesBaselineReview>>>(
        key,
        (current) =>
          current && {
            ...current,
            reviews: current.reviews.map((review) =>
              review.id === reviewId ? { ...review, discussions } : review,
            ),
          },
      );
      await client.invalidateQueries({ queryKey: key, exact: true });
    },
  });
  return (
    <div className="space-y-2 py-2">
      <label className="block">
        Reply to {label}
        <textarea
          className="block w-full rounded border bg-background p-2"
          maxLength={1000}
          disabled={action.isPending || action.isSuccess}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Visible to this client. Sent replies cannot be edited. Only the client can resolve the
        question.
      </p>
      <Button
        type="button"
        size="sm"
        disabled={!reply.trim() || action.isPending || action.isSuccess}
        onClick={() => action.mutate()}
      >
        {action.isPending ? "Sending…" : "Send reply"}
      </Button>
      {action.isError && <p role="alert">{action.error.message}</p>}
    </div>
  );
}
