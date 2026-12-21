import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { z } from "zod";

const revision = z.object({
  revision: z.number(), base_revision: z.number(), group_ids: z.array(z.number()),
  rationale: z.string(), author_id: z.string(), reviewed_at: z.string().nullable(),
  published_at: z.string().nullable(),
});

async function request(action: string, args: Record<string, unknown> = {}) {
  const { data, error } = await supabase.rpc("sales_intake_settings" as never, { p_action: action, ...args } as never);
  if (error) throw new Error(error.message);
  return data;
}

export function IntakeRevisions({ actor, ids, labels, preview }: {
  actor: string; ids: number[]; labels: Record<number, string>; preview: (ids: number[]) => void;
}) {
  const [reason, setReason] = useState("");
  const history = useQuery({
    queryKey: ["intake-revisions", actor],
    queryFn: async () => revision.array().parse(await request("history")),
    retry: false,
  });
  const active = history.data?.find((row) => row.published_at);
  const base = active?.revision ?? 0;
  const change = useMutation({
    mutationFn: async ({ action, target }: { action: "draft" | "approve" | "publish"; target: number }) =>
      revision.parse(await request(action, {
        p_revision: target, ...(action === "draft" ? { p_groups: ids, p_reason: reason.trim() } : {}),
      })),
    onSuccess: async (_, variables) => {
      if (variables.action === "draft") setReason("");
      await history.refetch();
    },
    retry: false,
  });
  if (history.isError) return <p role="alert">Revision history unavailable. Preview only. <Button variant="link" onClick={() => void history.refetch()}>Retry</Button></p>;
  if (!history.data) return <p>Loading revisions…</p>;
  const busy = change.isPending || history.isFetching;
  const describe = (items: number[]) => items.map((id) => labels[id]).join(", ");
  return (
    <section className="mt-4 space-y-3 border-t pt-3 text-sm">
      <p>Organization default · revision {base} · {active ? describe(active.group_ids) : "All groups"}</p>
      <label className="block">Reason for change
        <textarea className="block w-full rounded border bg-background p-2" maxLength={1000}
          value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
      </label>
      <Button disabled={busy || !ids.length || !reason.trim()} onClick={() => change.mutate({ action: "draft", target: base })}>Save draft</Button>
      {change.error && <p role="alert">{change.error.message} <Button variant="link" onClick={() => void history.refetch()}>Refresh</Button></p>}
      {history.data.map((row) => {
        const stale = row.base_revision !== base;
        const action = row.reviewed_at ? "publish" : "approve";
        return <div key={row.revision} className="space-y-1 border-t pt-2">
          <strong>Revision {row.revision} · {row.published_at ? "Published " + row.published_at : stale ? "Superseded" : row.reviewed_at ? "Approved" : "Draft"}</strong>
          <p>{describe(row.group_ids)}</p><p className="break-words">{row.rationale}</p>
          <Button variant="outline" disabled={busy} onClick={() => preview(row.group_ids)}>Preview revision</Button>
          {!stale && !row.published_at && (action === "approve" && actor === row.author_id
            ? <p>Another administrator must approve this draft.</p>
            : <Button disabled={busy} onClick={() => change.mutate({ action, target: row.revision })}>
              {action === "approve" ? "Approve revision" : "Publish for new Sales enquiries"}
            </Button>)}
        </div>;
      })}
    </section>
  );
}
