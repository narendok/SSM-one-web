import type { DashboardComplaintQueue } from "@/lib/service-complaint";
import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";

const queueLabels: Record<DashboardComplaintQueue, string> = {
  active: "View open complaints",
  responseToday: "View responses due today",
  closureToday: "View closures due today",
  response: "View overdue responses",
  overdue: "View overdue closures",
  mine: "View my open complaints",
  unassigned: "View unassigned complaints",
};

export function ComplaintQueueLink({queue}: {queue: DashboardComplaintQueue}) {
  return (
    <PermissionGate permission="customer_service.view">
      <Link
        to="/customer-service/complaints"
        search={{ queue }}
        className="mt-2 inline-block text-xs font-medium text-primary underline"
      >
        {queueLabels[queue]}
      </Link>
    </PermissionGate>
  );
}
