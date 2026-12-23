import { Reinspection } from "./Reinspection";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PermissionGate } from "@/components/PermissionGate";
import { Button } from "@/components/ui/button";

type Args = { p_ncr: string; p_vendor: string; p_revision: string; p_reference: string;
  p_containment: string; p_cause: string; p_action: string };
type Evidence = { evidence_ref: string; containment: string; recorded_at: string; root_cause: string; corrective_action: string };
type Result<T> = PromiseLike<{ data: T | null; error: { code?: string } | null }>;
// Pending schema. Keep the generated client intact until database rollout.
type Contract = {
  rpc(name: "record_supplier_response", args: Args): Result<string>;
  from(name: "supplier_response_evidence"): {
    select(fields: string): { eq(key: "ncr_id", id: string): { maybeSingle(): Result<Evidence> } };
  };
};
const db = supabase as unknown as Contract;

export function ResponseEntry({ row, actorId }: { row: Record<string, unknown>; actorId: string }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const key = ["supplier-response", actorId, row.id, row.updated_at];
  const evidence = useQuery({
    queryKey: key, enabled: open, retry: false, staleTime: 0,
    queryFn: async () => {
      const result = await db.from("supplier_response_evidence")
        .select("evidence_ref,containment,recorded_at,root_cause,corrective_action").eq("ncr_id", String(row.id)).maybeSingle();
      if (result.error) throw new Error("Evidence unavailable");
      return result.data;
    },
  });
  const save = useMutation({
    retry: false,
    mutationFn: async (args: Args) => {
      const { data, error } = await db.rpc("record_supplier_response", args);
      if (error || data !== args.p_ncr) throw new Error("Refresh the NCR and check access before retrying.");
    },
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["supplier-risk", actorId] }),
        client.invalidateQueries({ queryKey: ["supplier-metrics", actorId] }),
        client.invalidateQueries({ queryKey: ["supplier_ncrs", actorId] })]);
    },
  });
  const saved = evidence.data;
  const editable = ["OPEN","PENDING"].includes(String(row.status)) && !row.verified_at && !row.verified_by &&
    !row.root_cause && !row.corrective_action && row.updated_at && row.vendor_id && row.id;
  return <div className="mt-2">
    <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Response evidence</Button>
    {open && (evidence.isFetching || evidence.isPending ? <p>Checking evidence…</p>
      : evidence.isError ? <p role="alert">Could not check response evidence. <button onClick={() => void evidence.refetch()}>Retry</button></p>
      : saved ? <div className="space-y-1 break-words">
        <p>Evidence reference · {saved.evidence_ref}</p><p>Containment · {saved.containment}</p>
        <p>Recorded · {saved.recorded_at}</p>
        {(saved.root_cause !== row.root_cause || saved.corrective_action !== row.corrective_action) ?
          <p role="alert">The response differs from the NCR. Check both records with QA.</p> : Boolean(row.inspection_id && row.vendor_id && row.id && row.updated_at) &&
          <Reinspection key={String(row.updated_at)} row={row} actorId={actorId} />}
      </div> : save.isSuccess ? <p role="alert">Response submitted. Refresh to confirm evidence.</p>
      : editable ? <PermissionGate permission={["quality.edit","procurement.edit"]} fallback={<p>No response evidence recorded.</p>}>
        <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          if (save.isPending) return;
          const form = new FormData(event.currentTarget);
          const value = (name: string) => String(form.get(name) ?? "").trim();
          save.mutate({ p_ncr: String(row.id), p_vendor: String(row.vendor_id), p_revision: String(row.updated_at),
            p_reference: value("reference"), p_containment: value("containment"), p_cause: value("cause"), p_action: value("action") });
        }}>
          {[["reference","Supplier 8D or document reference"],["containment","Containment"],["cause","Reported root cause"],["action","Proposed corrective action"]].map(([name,label]) =>
            <label key={name} className="block">{label}<textarea className="block w-full rounded border bg-background p-1" name={name} maxLength={2000} required disabled={save.isPending} /></label>)}
          <p>QA re-inspection and approval remain separate.</p>
          {save.isError && <p role="alert">{save.error.message}</p>}
          <Button size="sm" disabled={save.isPending}>Record response</Button>
        </form>
      </PermissionGate> : <p>No linked response evidence.</p>)}
  </div>;
}
