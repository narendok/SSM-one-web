export const activeComplaintStates = ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"] as const;
export type ActiveComplaintState = (typeof activeComplaintStates)[number];
export type ComplaintAction = Exclude<ActiveComplaintState, "OPEN"> | "CLOSED";

export function canAdvanceComplaint(from: ActiveComplaintState, to: ComplaintAction) {
  return from === "INVESTIGATING"
    ? to === "PENDING_CUSTOMER" || to === "CLOSED"
    : to === "INVESTIGATING";
}

export const complaintQueues = {
  all: "All complaints",
  active: "All open",
  responseToday: "Response due today",
  closureToday: "Closure due today",
  response: "Response overdue",
  overdue: "Closure overdue",
  mine: "My open",
  unassigned: "Unassigned open",
} as const;
export type ComplaintQueue = keyof typeof complaintQueues;

export function parseComplaintQueue(value: unknown): ComplaintQueue | undefined {
  return typeof value === "string" && Object.hasOwn(complaintQueues, value)
    ? (value as ComplaintQueue)
    : undefined;
}

// Matches the department dashboard day boundary. Date-only deadlines include the due day.
export function complaintDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

// The service workflow trims customer updates. A date is overdue only after the UTC due day.
export const noRecordedResponse = 'customer_visible_update.is.null,customer_visible_update.eq.""';
export type DashboardComplaintQueue = Exclude<ComplaintQueue, "all">;
