export type ScheduleTask = { id: string; start: string | null; finish: string | null; dependsOn: string[] };
export type ScheduleIssue = { taskId: string; reason: "outside_phase" | "missing_dates" | "invalid_dates" | "outside_stage" | "missing_dependency" | "dependency_overlap" | "dependency_cycle" };

function validDay(day: string | null): day is string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(day + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === day;
}

/** Inclusive stage dates. A successor may start on the predecessor's finish day. */
export function validateTaskSchedule(stage: { start: string; finish: string }, tasks: ScheduleTask[], phase?: { start: string; finish: string }): ScheduleIssue[] {
  if (!validDay(stage.start) || !validDay(stage.finish) || stage.finish < stage.start) throw new Error("Invalid stage window");
  if (phase && (!validDay(phase.start) || !validDay(phase.finish) || phase.finish < phase.start)) throw new Error("Invalid phase window");
  const byId = new Map(tasks.map(task => [task.id, task]));
  if (byId.size !== tasks.length) throw new Error("Duplicate task IDs");
  const issues: ScheduleIssue[] = [];
  for (const task of tasks) {
    const add = (reason: ScheduleIssue["reason"]) => issues.push({ taskId: task.id, reason });
    if (phase && (stage.start < phase.start || stage.finish > phase.finish)) add("outside_phase");
    if (!task.start || !task.finish) add("missing_dates");
    else if (!validDay(task.start) || !validDay(task.finish) || task.finish < task.start) add("invalid_dates");
    else if (task.start < stage.start || task.finish > stage.finish) add("outside_stage");
    for (const id of task.dependsOn) {
      const predecessor = byId.get(id);
      if (!predecessor) add("missing_dependency");
      else if (validDay(predecessor.finish) && validDay(task.start) && predecessor.finish > task.start) add("dependency_overlap");
    }
    const visit = (id: string, path: Set<string>): boolean => {
      if (path.has(id)) return true;
      const next = new Set(path); next.add(id);
      return (byId.get(id)?.dependsOn ?? []).some(dep => visit(dep, next));
    };
    if (visit(task.id, new Set())) add("dependency_cycle");
  }
  return issues;
}
