import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { OperationalListPage } from "@/components/phase6/OperationalListPage";
export const Route = createFileRoute("/_authenticated/procurement/supplier-quality")({ validateSearch: (search: Record<string, unknown>) => ({ grn: z.string().uuid().optional().catch(undefined).parse(search.grn) }), component: SupplierQuality });
function SupplierQuality() {
  const { grn } = Route.useSearch();
  return <>{grn && <Link className="block px-4 pt-4 text-sm text-primary underline" to="/procurement/supplier-quality" search={{ grn: undefined }}>Show all supplier NCRs</Link>}<OperationalListPage receiptId={grn} config={{ title: "Supplier quality", description: "Track supplier non-conformances, root cause, corrective actions, and verification.", table: "supplier_ncrs", columns: [{ key: "ncr_number", label: "NCR" }, { key: "vendor_id", label: "Vendor" }, { key: "grn_number", label: "Source GRN" }, { key: "issue_summary", label: "Issue" }, { key: "status", label: "Status" }, { key: "response_due_date", label: "Response due" }], inputs: [{ key: "ncr_number", label: "NCR number" }, { key: "vendor_id", label: "Vendor ID" }, { key: "issue_summary", label: "Issue summary", type: "textarea" }, { key: "response_due_date", label: "Response due", type: "date" }, { key: "status", label: "Status" }] }} /></>;
}