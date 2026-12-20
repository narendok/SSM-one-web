import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  readSalesCommercialEditor,
  saveSalesCommercialEditor,
} from "@/lib/sales-commercial-editor.functions";
import type { CustomerRequirement } from "@/lib/sales";

type Editor = NonNullable<Awaited<ReturnType<typeof readSalesCommercialEditor>>>;
type Requirement = Pick<CustomerRequirement, "id" | "title" | "requirement_number">;
const stages = [
  "draft",
  "internal_review",
  "sent",
  "customer_authorized",
  "declined",
  "expired",
] as const;

export function SalesCommercialAuthorization({
  actorId,
  requirements,
}: {
  actorId: string;
  requirements: Requirement[];
}) {
  const [requirementId, setRequirementId] = useState(
    requirements.length === 1 ? requirements[0].id : "",
  );
  const requirement = requirements.find((item) => item.id === requirementId);
  return (
    <details className="mt-4 space-y-3 rounded-md border p-3">
      <summary className="cursor-pointer font-medium">Commercial authorization</summary>
      {requirements.length > 1 && (
        <label className="grid gap-1 text-sm">
          Requirement
          <select
            className="h-9 rounded border bg-background px-2"
            value={requirementId}
            onChange={(event) => setRequirementId(event.target.value)}
          >
            <option value="">Select requirement</option>
            {requirements.map((item) => (
              <option key={item.id} value={item.id}>
                {item.requirement_number} · {item.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {requirement && (
        <CommercialSource key={requirement.id} actorId={actorId} requirement={requirement} />
      )}
    </details>
  );
}

function CommercialSource({ actorId, requirement }: { actorId: string; requirement: Requirement }) {
  const read = useServerFn(readSalesCommercialEditor);
  const key = ["commercial-authorization", actorId, requirement.id] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => read({ data: { requirementId: requirement.id } }),
    retry: false,
    refetchOnMount: "always",
  });
  if (query.isError) return <p role="alert">Commercial terms could not be loaded.</p>;
  if (!query.isFetchedAfterMount) return <p className="text-sm">Loading commercial terms…</p>;
  if (!query.data)
    return <p className="text-sm">Commercial editing is unavailable for this requirement.</p>;

  return (
    <CommercialEditor
      key={query.data.revision_number}
      source={query.data}
      requirement={requirement}
      queryKey={key}
    />
  );
}

function CommercialEditor({
  source,
  requirement,
  queryKey,
}: {
  source: Editor;
  requirement: Requirement;
  queryKey: readonly string[];
}) {
  const save = useServerFn(saveSalesCommercialEditor);
  const client = useQueryClient();
  const requestKey = useRef<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [quotation, setQuotation] = useState(source.quotation_reference ?? "");
  const [currency, setCurrency] = useState(source.currency);
  const [amount, setAmount] = useState(source.quoted_amount?.toString() ?? "");
  const [status, setStatus] = useState(source.status);
  const [authorization, setAuthorization] = useState(source.authorization_reference ?? "");
  const [notes, setNotes] = useState(source.notes ?? "");
  const submission = useMutation({
    mutationFn: (key: string) =>
      save({
        data: {
          requirementId: requirement.id,
          expectedRevision: source.revision_number,
          requestKey: key,
          quotation,
          currency,
          amount: amount.trim() ? Number(amount) : null,
          status,
          authorization,
          notes,
        },
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey, exact: true }),
        client.invalidateQueries({ queryKey: ["sales_overview"] }),
        client.invalidateQueries({ queryKey: ["sales-baseline-lock"] }),
      ]);
    },
  });
  const disabled = !editing || Boolean(requestKey.current);
  const valid =
    currency.trim().length >= 3 &&
    (status !== "customer_authorized" || authorization.trim().length > 0);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!editing || !valid || submission.isPending || submission.isSuccess) return;
        requestKey.current ??= crypto.randomUUID();
        submission.mutate(requestKey.current);
      }}
    >
      <p className="text-sm">
        {requirement.requirement_number} ·{" "}
        {source.revision_number
          ? `Commercial revision ${source.revision_number}`
          : "New commercial record"}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Quotation reference
          <Input
            disabled={disabled}
            maxLength={160}
            value={quotation}
            onChange={(event) => setQuotation(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Quoted amount
          <Input
            disabled={disabled}
            type="number"
            min="0"
            step="any"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Currency
          <Input
            disabled={disabled}
            maxLength={8}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className="h-9 rounded border bg-background px-2"
            disabled={disabled}
            value={status}
            onChange={(event) => {
              const next = stages.find((stage) => stage === event.target.value);
              if (next) setStatus(next);
            }}
          >
            {stages.map((stage) => (
              <option key={stage} value={stage}>
                {stage.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Authorization reference
          <Input
            disabled={disabled}
            maxLength={240}
            value={authorization}
            onChange={(event) => setAuthorization(event.target.value)}
          />
        </label>
      </div>
      <label className="grid gap-1 text-sm">
        Notes
        <Textarea
          disabled={disabled}
          maxLength={4000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      {editing ? (
        <Button
          type="submit"
          size="sm"
          disabled={!valid || submission.isPending || submission.isSuccess}
        >
          {submission.isError ? "Retry save" : "Save commercial record"}
        </Button>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
          Edit commercial record
        </Button>
      )}
      {submission.isError && (
        <div className="space-y-2">
          <p role="alert" className="text-sm">
            {submission.error.message}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await client.invalidateQueries({ queryKey, exact: true });
              if (client.getQueryState(queryKey)?.status === "success") {
                requestKey.current = null;
                submission.reset();
              }
            }}
          >
            Reload saved record
          </Button>
        </div>
      )}
    </form>
  );
}
