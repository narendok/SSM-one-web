export const orderQueues = {
  open: ["DRAFT", "SENT", "PARTIALLY_RECEIVED"],
  receiving: ["SENT", "PARTIALLY_RECEIVED"],
} as const;
export const reviewStatuses = ["SUBMITTED", "UNDER_REVIEW", "PENDING_APPROVAL"];
export type PurchaseQueue = keyof typeof orderQueues | "review";

export function matchesOrderQueue(status: string, filter: string) {
  if (filter === "open" || filter === "receiving")
    return orderQueues[filter].some(value => value === status);
  return filter === "all" || filter === status;
}
