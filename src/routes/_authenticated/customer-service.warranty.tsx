import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/warranty")({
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
          title: "Warranty claims",
          description:
            "Review warranty eligibility using linked customer and unit records with human approval.",
          table: "customer_warranty_claims",
          columns: [
            { key: "claim_code", label: "Claim" },
            { key: "claim_summary", label: "Summary" },
            { key: "complaint_code", label: "Complaint" },
            { key: "dispatch_number", label: "Dispatch" },
            { key: "dispatch_customer", label: "Dispatch customer" },
            { key: "shipped_serial", label: "Shipped serial" },
            { key: "firmware_reference", label: "Firmware reference" },
            { key: "eligibility_status", label: "Eligibility" },
            { key: "status", label: "Status" },
          ],
          inputs: [
            { key: "claim_summary", label: "Claim summary", type: "textarea", required: true },
            { key: "complaint_id", label: "Complaint (optional)" },
          ],
          createLabel: "Register warranty claim",
        }}
      />
    </PermissionGate>
  );
}
