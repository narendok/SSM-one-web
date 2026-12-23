import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

type Metrics = {
  vendor_id: string; vendor_name: string; receipts: number; dated: number; on_time: number;
  measured: number; inspected: number; defective: number; lots: number; accepted: number; rejected: number; claims: number; responded: number;
  within_sla: number; overdue: number; verified: number;
};
const db = supabase as unknown as {
  rpc(name: "supplier_month_metrics", args: { p_month: string }): PromiseLike<{
    data: Metrics[] | null; error: { code?: string } | null;
  }>;
};
function rate(count: number, total: number) {
  return total ? (100 * count / total).toFixed(1) + "% (" + count + "/" + total + ")" : "No eligible records";
}

export function SupplierMetrics({ actorId }: { actorId: string }) {
  const [open, setOpen] = useState(false);
  const current = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(current);
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= current;
  const query = useQuery({
    queryKey: ["supplier-metrics", actorId, month], enabled: open && valid, retry: false, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("supplier_month_metrics", { p_month: month + "-01" });
      if (error?.code === "42501") throw new Error("Available to assigned Purchase and QA leads.");
      if (error || !data) throw new Error("Could not load the scorecard.");
      return data;
    },
  });
  return <details className="rounded-md border p-3 text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Monthly supplier scorecard</summary>
    {open && <div className="mt-3 space-y-3">
      <label>Reporting month (UTC) <input className="rounded border bg-background p-1" type="month" max={current}
        value={month} onChange={event => setMonth(event.target.value)} /></label>
      <button className="ml-3 underline" disabled={!valid || query.isFetching} onClick={() => void query.refetch()}>Refresh</button>
      <p>All suppliers. Receipts use original PO dates. Acceptance covers decided inspections on those receipts.
        Claims use the NCR creation month and the latest evidence.</p>
      {!valid ? <p>Select a current or past month.</p> : query.isError ? <p role="alert">{query.error.message}</p>
        : query.isFetching || !query.data ? <p>Loading supplier metrics…</p>
        : !query.data.length ? <p>No receipts or linked claims for this month.</p>
        : <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr>{["Supplier","On-time receipts","Lot acceptance","Sample defect PPM","Linked claims","Response logged on time","Overdue unanswered","QA verified"].map(label =>
            <th className="p-2" key={label}>{label}</th>)}</tr></thead>
          <tbody>{query.data.map(m => <tr key={m.vendor_id} className="border-t align-top">
            <th className="p-2">{m.vendor_name || m.vendor_id}</th>
            <td className="p-2">{rate(m.on_time,m.dated)}<p>{m.receipts-m.dated} undated</p></td>
            <td className="p-2">{rate(m.accepted,m.accepted+m.rejected)}<p>{m.lots-m.accepted-m.rejected} other inspections</p></td>
            <td className="p-2">{m.inspected > 0 ? (1000000 * m.defective / m.inspected).toFixed(1) : "Unmeasured"}
              <p>{m.defective} defective / {m.inspected} inspected</p>
              <p>{m.measured} of {m.accepted + m.rejected} decided lots measured</p></td>
            <td className="p-2">{m.claims}</td>
            <td className="p-2">{rate(m.within_sla,m.responded)}<p>{m.claims-m.responded} unanswered</p></td>
            <td className="p-2">{m.overdue}</td><td className="p-2">{m.verified}</td>
          </tr>)}</tbody>
        </table></div>}
      <p className="text-xs text-muted-foreground">Response timing uses the portal entry date against the NCR due date or seven days from creation when no due date exists. Sample PPM counts defective units per million inspected across measured final decisions. Unmeasured lots are excluded.</p>
    </div>}
  </details>;
}
