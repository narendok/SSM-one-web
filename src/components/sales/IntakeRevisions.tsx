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

export function useIntakeHistory(actor?: string) {
  return useQuery({
    queryKey: ["intake-revisions", actor],
    queryFn: async () => revision.array().parse(await request("history")),
    enabled: !!actor,
    retry: false,
  });
}

export function IntakeRevisions({ actor, ids, labels, preview, history, draftBase, reset }: {
  history: ReturnType<typeof useIntakeHistory>;
  draftBase: number | null;
  reset: () => void;
  actor: string; ids: number[]; labels: Record<number, string>; preview: (ids: number[]) => void;
}) {
  const [reason, setReason] = useState("");

  const active = history.data?.find((row) => row.published_at);
  const base = active?.revision ?? 0;
  const outdated = draftBase !== null && draftBase !== base;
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
  const defaults = Object.keys(labels).map(Number);
  const versions = new Map(history.data.filter((row) => row.published_at)
    .map((row) => [row.revision, row.group_ids] as const));
  versions.set(0, defaults);
  const describe = (items: number[]) => items.map((id) => labels[id]).join(", ");
  function differences(from: number, to: number[]) {
    const original = versions.get(from);
    if (!original) return <p role="alert">Base revision {from} unavailable. Refresh history.</p>;
    const added = to.filter((id) => !original.includes(id));
    const removed = original.filter((id) => !to.includes(id));
    if (!added.length && !removed.length) return <p>No group changes from revision {from}.</p>;
    return <div className="rounded-md bg-muted p-2">
      <p className="font-medium">Changes from revision {from}</p>
      {!!added.length && <p>Added · {describe(added)}</p>}
      {!!removed.length && <p>Removed · {describe(removed)}</p>}
    </div>;
  }
  return (
    <section className="mt-4 space-y-3 border-t pt-3 text-sm">
      <p>Organization default · revision {base} · {active ? describe(active.group_ids) : "All groups"}</p>
      {outdated && <div role="alert">
        Revision {base} is now active. Your selection is still based on revision {draftBase}.
        <Button variant="link" onClick={() => { reset(); setReason(""); }}>Load current groups and discard draft</Button>
      </div>}
      {differences(draftBase ?? base, ids)}
      <label className="block">Reason for change
        <textarea className="block w-full rounded border bg-background p-2" maxLength={1000}
          value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
      </label>
      <Button disabled={busy || outdated || draftBase === null || ids.join() === (active?.group_ids ?? defaults).join() || !ids.length || !reason.trim()} onClick={() => change.mutate({ action: "draft", target: base })}>Save draft</Button>
      {change.error && <p role="alert">{change.error.message} <Button variant="link" onClick={() => void history.refetch()}>Refresh</Button></p>}
      {history.data.map((row) => {
        const stale = row.base_revision !== base;
        const action = row.reviewed_at ? "publish" : "approve";
        return <div key={row.revision} className="space-y-1 border-t pt-2">
          <strong>Revision {row.revision} · {row.published_at ? "Published " + row.published_at : stale ? "Superseded" : row.reviewed_at ? "Approved" : "Draft"}</strong>
          {differences(row.base_revision, row.group_ids)}
          <p>{describe(row.group_ids)}</p><p className="break-words">{row.rationale}</p>
          <Button variant="outline" disabled={busy} onClick={() => preview(row.group_ids)}>Preview revision</Button>
          {versions.has(row.base_revision) && !stale && !row.published_at && (action === "approve" && actor === row.author_id
            ? <p>Another administrator must approve this draft.</p>
            : <Button disabled={busy} onClick={() => change.mutate({ action, target: row.revision })}>
              {action === "approve" ? "Approve revision" : "Publish for new Sales enquiries"}
            </Button>)}
        </div>;
      })}
    </section>
  );
}
