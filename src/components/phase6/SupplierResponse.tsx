import { ResponseEntry } from "./ResponseEntry";
type Row = Record<string, unknown>;
const present = (value: unknown) => typeof value === "string" && !!value.trim();

export function supplierFollowUp(row: Row, now: number) {
  const cause = present(row.root_cause);
  const action = present(row.corrective_action);
  const signed = present(row.verified_by) && typeof row.verified_at === "string" &&
    Number.isFinite(Date.parse(row.verified_at)) && Date.parse(row.verified_at) <= now;
  if (signed && cause && action) return "Verification recorded";
  if (row.verified_at || row.verified_by || row.status === "CLOSED" || row.status === "VERIFIED")
    return "Check verification evidence";
  if (cause && action) return "Awaiting QA verification";
  const due = row.response_due_date;
  if (typeof due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(due) &&
      Number.isFinite(Date.parse(due)) && new Date(due).toISOString().slice(0, 10) === due) {
    const today = new Date(now).toISOString().slice(0, 10);
    if (due < today) return "Past due · incomplete response";
    if (due === today) return "Awaiting response · due today";
  }
  if (typeof row.created_at === "string" && now - Date.parse(row.created_at) > 7 * 86400000)
    return "Review with Purchase and QA";
  return "Awaiting response details";
}

export function SupplierResponse({ row, label, actorId }: { row: Row; label: string; actorId: string }) {
  return <details className="min-w-48 max-w-72 whitespace-normal">
    <summary className="cursor-pointer text-primary">{label}</summary>
    <dl className="mt-2 space-y-1 break-words">
      <dt className="font-medium">Root cause</dt>
      <dd>{present(row.root_cause) ? String(row.root_cause) : "Not recorded"}</dd>
      <dt className="font-medium">Corrective action</dt>
      <dd>{present(row.corrective_action) ? String(row.corrective_action) : "Not recorded"}</dd>
      <dt className="font-medium">Verification timestamp</dt>
      <dd>{present(row.verified_at) ? String(row.verified_at) : "Not recorded"}</dd>
    </dl>
    {import.meta.env.VITE_SUPPLIER_RESPONSE_ENABLED === "true" && <ResponseEntry actorId={actorId} row={row} />}
  </details>;
}
