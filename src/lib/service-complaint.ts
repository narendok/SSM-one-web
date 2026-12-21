export const activeComplaintStates = ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"] as const;
export type ActiveComplaintState = (typeof activeComplaintStates)[number];
export type ComplaintAction = Exclude<ActiveComplaintState, "OPEN"> | "CLOSED";

export function canAdvanceComplaint(from: ActiveComplaintState, to: ComplaintAction) {
  return from === "INVESTIGATING"
    ? to === "PENDING_CUSTOMER" || to === "CLOSED"
    : to === "INVESTIGATING";
}
