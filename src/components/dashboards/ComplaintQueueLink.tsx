import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";

export function ComplaintQueueLink({queue}: {queue: "active" | "overdue"}) {
  return (
    <PermissionGate permission="customer_service.view">
      <Link
        to="/customer-service/complaints"
        search={{ queue }}
        className="mt-2 inline-block text-xs font-medium text-primary underline"
      >
        {queue === "overdue" ? "View overdue closures" : "View open complaints"}
      </Link>
    </PermissionGate>
  );
}
