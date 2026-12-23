import { DispatchHandoffs } from "@/components/phase9/DispatchHandoffs";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Phase9ListPage } from "@/components/phase9/Phase9ListPage";
export const Route = createFileRoute("/_authenticated/customer-service/")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(search.unit === undefined ? {} : { unit: z.string().uuid().catch("invalid").parse(search.unit) }),
    dispatch: z.string().uuid().optional().catch(undefined).parse(search.dispatch),
  }),
  component: ServiceDesk,
});

function ServiceDesk() {
  const { dispatch, unit } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <PermissionGate permission="customer_service.view">
      {!dispatch && <div className="px-4 pt-4 md:px-6"><DispatchHandoffs /></div>}
      <Phase9ListPage
        dispatchHandoffId={dispatch}
        dispatchUnitId={dispatch ? unit : undefined}
        onDispatchHandoffClosed={() => void navigate({ search: { dispatch: undefined, unit: undefined }, replace: true })}
        config={{
          eyebrow: "Customer service",
          title: "Customer service desk",
          description:
            "Coordinate customer complaints and customer-quality records while preserving private internal analysis.",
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
