import {OPEN_TASK_STATUSES, type ProjectTask} from "./tasks";
import {groupWorkspaceTasks} from "./task-workspace";
/** Only a confirmed account email matching the joined assignee identifies personal work. */
export function personalWorkPulse(tasks: ProjectTask[], email: string | undefined, today: string) {
  const normalized = email?.trim().toLowerCase();
  const assigned = normalized ? tasks.filter(t=>t.assignee_id && t.assignee?.id === t.assignee_id &&
    t.assignee.email?.trim().toLowerCase() === normalized && OPEN_TASK_STATUSES.includes(t.status)) : [];
  const groups = groupWorkspaceTasks(assigned, [], today);
  return {
    assigned, today: groups.today, later: groups.later,
    dueToday: assigned.filter(t=>t.due_date===today).length,
    overdue: assigned.filter(t=>t.due_date && t.due_date<today).length,
    blocked: assigned.filter(t=>t.status==="blocked").length,
  };
}
