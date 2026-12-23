import { parseComplaintQueue } from "@/lib/service-complaint";
import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/complaints")({
  validateSearch: (search: Record<string, unknown>) => ({
    queue: parseComplaintQueue(search.queue),
  }),
  component: Complaints,
});

function Complaints() {
  const { queue } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGate permission="customer_service.view">
      <Phase9ListPage
        queue={queue ?? "all"}
        onQueueChange={(next) => void navigate({ search: { queue: next } })}
        config={{
          eyebrow: "Customer service",
          title: "Customer complaints",
          description:
            "Track response, corrective actions and evidence for customer complaints without duplicating CAPA.",
          table: "customer_complaints",
          columns: [
            { key: "complaint_code", label: "Complaint" },
            { key: "title", label: "Title" },
            { key: "dispatch_number", label: "Dispatch" },
            { key: "dispatch_customer", label: "Dispatch customer" },
            { key: "shipped_serial", label: "Shipped serial" },
            { key: "firmware_reference", label: "Firmware reference" },
            { key: "severity", label: "Severity" },
            { key: "status", label: "Status" },
            { key: "response_due_date", label: "Response due" },
            { key: "closure_due_date", label: "Closure due" },
          ],
          inputs: [
            { key: "title", label: "Complaint title", required: true },
            { key: "description", label: "Description", type: "textarea", required: true },
            {
              key: "severity",
              label: "Severity",
              required: true,
              options: [
                { value: "LOW", label: "Low" },
                { value: "MEDIUM", label: "Medium" },
                { value: "HIGH", label: "High" },
                { value: "CRITICAL", label: "Critical" },
              ],
            },
            { key: "dispatch_id", label: "Dispatch (optional)" },
            { key: "production_unit_id", label: "Shipped unit (optional)" },
            { key: "response_due_date", label: "Response due", type: "date" },
            { key: "closure_due_date", label: "Closure due", type: "date" },
          ],
          createLabel: "Register complaint",
        }}
      />
    </PermissionGate>
  );
}
