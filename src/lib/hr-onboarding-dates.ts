/** Compare date-only deadlines in the viewer's local calendar. */
export function onboardingDueState(dueDate: string | null, status: string, today = new Date()): "completed" | "unscheduled" | "overdue" | "today" | "upcoming" {
  if (status === "completed") return "completed";
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return "unscheduled";
  const current = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  return dueDate < current ? "overdue" : dueDate === current ? "today" : "upcoming";
}
