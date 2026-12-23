import { buckets } from "@/components/phase6/PaymentSummary";
import { FinanceMatchPreview } from "@/components/phase6/FinanceMatchPreview";
import { AcceptedReceipts } from "@/components/phase6/AcceptedReceipts";
import { ReceiptReview } from "@/components/phase6/ReceiptReview";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { PermissionGate } from "@/components/PermissionGate";
import { OperationalListPage } from "@/components/phase6/OperationalListPage";
export const Route = createFileRoute("/_authenticated/finance/payment-plans")({
  validateSearch: (search: Record<string, unknown>): { order: string | undefined; status: string | undefined; schedule?: string } => ({
    schedule: z.enum(buckets).optional().catch(undefined).parse(search.schedule),
    order: z.string().uuid().optional().catch(undefined).parse(search.order),
    status: ["APPROVED", "BLOCKED", "PAID", "CANCELLED"].includes(String(search.status))
      ? String(search.status)
      : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Payment milestones — SSM One" },
      {
        name: "description",
        content: "Review, approve, block, and record supplier payment milestones.",
      },
      { property: "og:title", content: "Payment milestones — SSM One" },
      { property: "og:description", content: "Finance controls for supplier payment milestones." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PaymentMilestonesPage,
});

function PaymentMilestonesPage() {
  const { order, status, schedule } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGate
      permission="finance.view"
      fallback={
        <p className="p-6 text-sm text-muted-foreground">
          You do not have access to payment milestones.
        </p>
      }
    >
      {order && (
        <nav aria-label="Purchase order evidence" className="flex flex-wrap gap-4 px-4 pt-4 text-sm text-primary underline">
          <Link to="/finance/payment-plans" search={{ order: undefined, status: undefined }}>Show all payment milestones</Link>
          <PermissionGate permission="procurement.view">
            <Link to="/procurement/inward" search={{ grn: undefined, order }}>View goods receipts</Link>
          </PermissionGate>
        </nav>
      )}
      {!order && import.meta.env.VITE_AP_RESERVATIONS_ENABLED === "true" && <AcceptedReceipts />}
      {!order && import.meta.env.VITE_FINANCE_PREVIEW_ENABLED === "true" && <PermissionGate permission="finance.edit"><FinanceMatchPreview /></PermissionGate>}
      {order && <ReceiptReview order={order} />}
      <OperationalListPage
        purchaseOrderId={order}
        scheduleFilter={{
          value: schedule ?? "",
          choose: value => void navigate({ search: { order, status, schedule: value || undefined }, replace: true }),
        }}
        status={status}
        onStatusChange={(value) =>
          void navigate({ search: { order, status: value || undefined }, replace: true })
        }
        config={{
          title: "Payment milestones",
          description:
            "Plan vendor advances and milestone payments with finance review before release.",
          table: "payment_milestones",
          columns: [
            { key: "vendor_name", label: "Vendor" },
            { key: "purchase_order_number", label: "Purchase order" },
            { key: "milestone_type", label: "Milestone" },
            { key: "amount", label: "Amount" },
            { key: "currency", label: "Currency" },
            { key: "due_date", label: "Due" },
            { key: "status", label: "Status" },
          ],
          inputs: [
            { key: "vendor_id", label: "Vendor" },
            { key: "po_id", label: "Purchase order (optional)" },
            { key: "milestone_type", label: "Milestone type" },
            { key: "amount", label: "Amount (GST-exclusive)", type: "number" },
            { key: "due_date", label: "Payment due date", type: "date" },
            { key: "notes", label: "Notes", type: "textarea" },
          ],
          review: {
            type: "payment_milestone",
            decisions: [
              { value: "APPROVED", label: "Approve" },
              { value: "BLOCKED", label: "Block", tone: "outline" },
              { value: "PAID", label: "Mark paid" },
              { value: "CANCELLED", label: "Cancel", tone: "destructive" },
            ],
          },
        }}
      />
    </PermissionGate>
  );
}
