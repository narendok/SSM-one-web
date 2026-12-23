import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/returns")({
  validateSearch: (search: Record<string, unknown>): { complaint?: string } => ({
    complaint: typeof search.complaint === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(search.complaint)
      ? search.complaint : undefined,
  }),
  component: Register,
});

function Register() {
  const { complaint } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGate permission="customer_service.view">
      <Phase9ListPage
        key={complaint ?? "all"}
        complaintFilter={complaint}
        clearComplaintFilter={() => void navigate({ search: {} })}
        config={{
          eyebrow: "Customer service",
          title: "Customer returns",
          description:
            "Track RMA receipt and disposition with linked complaint and warranty evidence.",
          table: "customer_returns",
          columns: [
            { key: "return_code", label: "Return" },
            { key: "complaint_code", label: "Complaint" },
            { key: "claim_code", label: "Warranty claim" },
            { key: "warranty_review", label: "Warranty review" },
            { key: "dispatch_number", label: "Dispatch" },
            { key: "dispatch_customer", label: "Dispatch customer" },
            { key: "shipped_serial", label: "Shipped serial" },
            { key: "firmware_reference", label: "Firmware reference" },
            { key: "received_date", label: "Received" },
            { key: "return_reason", label: "Reason" },
            { key: "disposition", label: "Disposition" },
            { key: "status", label: "Status" },
          ],
          inputs: [
            { key: "complaint_id", label: "Complaint (optional)" },
            { key: "warranty_claim_id", label: "Warranty claim (optional)" },
            { key: "return_reason", label: "Return reason", type: "textarea" },
          ],
          createLabel: "Register return",
        }}
      />
    </PermissionGate>
  );
}
