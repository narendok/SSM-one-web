import { z } from "zod";
import { parseComplaintQueue, type ComplaintQueue } from "@/lib/service-complaint";
import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/complaints")({
  validateSearch: (search: Record<string, unknown>): { queue?: ComplaintQueue; shipment?: string; complaint?: string } => {
    const complaint = z.string().uuid().optional().parse(search.complaint);
    if (complaint) return { complaint };
    return {
      shipment: z.string().uuid().optional().parse(search.shipment),
      queue: parseComplaintQueue(search.queue),
    };
  },
  component: Complaints,
});

function Complaints() {
  const { queue, shipment, complaint } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGate permission="customer_service.view">
      <Phase9ListPage
        key={complaint ?? shipment ?? "all"}
        complaintFilter={complaint}
        clearComplaintFilter={() => void navigate({ search: {} })}
        shipmentFilter={shipment}
        clearShipmentFilter={() => void navigate({ search: { queue } })}
        queue={queue ?? "all"}
        onQueueChange={(next) => void navigate({ search: { queue: next, shipment } })}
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
