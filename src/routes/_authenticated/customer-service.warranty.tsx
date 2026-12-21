import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/warranty")({
  component: () => (
    <PermissionGate permission="customer_service.view">
      <Phase9ListPage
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
  ),
});
