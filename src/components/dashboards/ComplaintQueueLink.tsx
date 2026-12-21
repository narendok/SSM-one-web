import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";

export function ComplaintQueueLink() {
  return (
    <PermissionGate permission="customer_service.view">
      <Link
        to="/customer-service/complaints"
        search={{ queue: "active" }}
        className="mt-2 inline-block text-xs font-medium text-primary underline"
      >
        View open complaints
      </Link>
    </PermissionGate>
  );
}
