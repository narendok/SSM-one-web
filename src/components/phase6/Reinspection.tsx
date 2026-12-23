import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PermissionGate } from "@/components/PermissionGate";
import { Button } from "@/components/ui/button";

type Report = { id: string; report_ref: string; findings: string; outcome: "PASS" | "FAIL"; recorded_at: string };
type Input = { p_ncr: string; p_revision: string; p_vendor: string; p_inspection: string;
  p_previous: string | null; p_report: string; p_findings: string; p_outcome: string };
type Result<T> = PromiseLike<{ data: T | null; error: unknown }>;
// Pending schema until the generated client is refreshed.
const db = supabase as unknown as {
  from(table: "supplier_reinspections"): { select(fields: string): { eq(field: string, id: string): {
    order(key: string, options: { ascending: boolean }): Result<Report[]>
  } } };
  rpc(name: "can_verify_supplier_action", args: {p_ncr:string; p_pass:string}): Result<boolean>;
  rpc(name: "verify_supplier_action", args: {p_ncr:string; p_pass:string; p_revision:string}): Result<string>;
  rpc(name: "record_supplier_reinspection", args: Input): Result<string>;
};

export function Reinspection({ row, actorId }: { row: Record<string, unknown>; actorId: string }) {
  const client = useQueryClient();
  const key = ["supplier-reinspection", actorId, row.id, row.vendor_id, row.inspection_id, row.updated_at];
  const history = useQuery({
    queryKey: key, retry: false,
    queryFn: async () => {
      const result = await db.from("supplier_reinspections").select("id,report_ref,findings,outcome,recorded_at")
        .eq("ncr_id", String(row.id)).order("recorded_at", { ascending: false });
      if (result.error || !result.data) throw new Error("QA history unavailable");
      return result.data;
    },
  });
  const save = useMutation({
    retry: false,
    mutationFn: async (input: Input) => {
      const result = await db.rpc("record_supplier_reinspection", input);
      if (result.error || !result.data) throw new Error("Review the latest reports and check QA access before retrying.");
      return result.data;
    },
    onSettled: async () => { await client.invalidateQueries({ queryKey: key }); },
  });
  const passed = history.data?.[0];
  const eligible = useQuery({
    queryKey: ["verify-supplier", ...key, passed?.id], retry: false,
    enabled: passed?.outcome === "PASS" && !row.verified_at && !row.verified_by && ["OPEN","PENDING"].includes(String(row.status)),
    queryFn: async () => {
      const result = await db.rpc("can_verify_supplier_action",{p_ncr:String(row.id),p_pass:passed!.id});
      if (result.error) throw new Error("Verification access unavailable");
      return result.data === true;
    },
  });
  const verify = useMutation({
    retry: false,
    mutationFn: async (pass: string) => {
      const result = await db.rpc("verify_supplier_action",{p_ncr:String(row.id),p_revision:String(row.updated_at),p_pass:pass});
      if (result.error || result.data !== row.id) throw new Error("Verification was not confirmed. Refresh the NCR and check QA authority.");
    },
    onSettled: async () => {
      await Promise.all(["supplier_ncrs","supplier-metrics"].map(name => client.invalidateQueries({queryKey:[name,actorId]})));
    },
  });
  if (history.isError) return <p role="alert">QA history unavailable. <button onClick={() => void history.refetch()}>Retry</button></p>;
  if (!history.data) return <p>Checking re-inspections…</p>;
  const latest = history.data[0];
  const open = ["OPEN","PENDING"].includes(String(row.status)) && !row.verified_at && !row.verified_by;
  return <section className="space-y-2 border-t pt-2">
    <p className="font-medium">QA re-inspection</p>
    {history.data.map(report => <div key={report.id}>
      <p>{report.outcome} · {report.report_ref} · {new Date(report.recorded_at).toLocaleString()}</p>
      <p className="whitespace-pre-wrap">{report.findings}</p>
    </div>)}
    {open && <p>Approval and stock release are separate decisions.</p>}
    {open && latest?.outcome === "PASS" && <div>
      {eligible.isError ? <p role="alert">Could not check verification access.</p>
        : eligible.data ? <Button size="sm" disabled={history.isFetching || verify.isPending || verify.isSuccess}
          onClick={() => verify.mutate(latest.id)}>Verify corrective action</Button>
        : <p>Independent QA lead review required.</p>}
      {verify.isError && <p role="alert">{verify.error.message}</p>}
      {verify.isSuccess && <p>Refresh the NCR to confirm verification.</p>}
    </div>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    {save.data && !history.data.some(report => report.id === save.data)
      ? <p role="alert">Report not confirmed. <button onClick={() => void history.refetch()}>Refresh reports</button></p>
      : open && latest?.outcome !== "PASS" && <PermissionGate permission="quality.edit">
        <form className="space-y-2" key={latest?.id ?? "first"} onSubmit={event => {
          event.preventDefault();
          if (save.isPending || history.isFetching) return;
          const form = new FormData(event.currentTarget);
          const value = (name: string) => String(form.get(name) ?? "").trim();
          save.mutate({ p_ncr: String(row.id), p_vendor: String(row.vendor_id), p_inspection: String(row.inspection_id),
            p_revision: String(row.updated_at), p_previous: latest?.id ?? null,
            p_report: value("reference"), p_findings: value("findings"), p_outcome: value("outcome") });
        }}>
          <label className="block">Report reference<input className="block w-full rounded border bg-background p-1" name="reference" required maxLength={200} /></label>
          <label className="block">Observed findings<textarea className="block w-full rounded border bg-background p-1" name="findings" required maxLength={2000} /></label>
          <label className="block">Result<select name="outcome" className="block rounded border bg-background p-1" required defaultValue="">
            <option value="">Select result</option><option value="FAIL">Fail</option><option value="PASS">Pass</option>
          </select></label>
          <Button size="sm" disabled={save.isPending || history.isFetching}>Record re-inspection</Button>
        </form>
      </PermissionGate>}
  </section>;
}
