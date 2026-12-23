import {validateTaskSchedule, type ScheduleTask} from "./feasibility-task-schedule";
export type TimingDefault = {id:string; durationDays:number | null; dependsOn:string[]};
function addDays(day:string, days:number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
/** Calendar-day suggestions only. Missing defaults and unresolved dependencies remain unscheduled. */
export function suggestTaskWindows(stage:{start:string;finish:string}, defaults:TimingDefault[]): ScheduleTask[] {
  validateTaskSchedule(stage, []);
  if (new Set(defaults.map(t=>t.id)).size !== defaults.length) throw new Error("Duplicate task IDs");
  const results = new Map<string,ScheduleTask>();
  const pending = new Map(defaults.map(t=>[t.id,t]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id,task] of pending) {
      if (!task.durationDays || !Number.isSafeInteger(task.durationDays) || task.durationDays < 1 || task.durationDays > 36500) continue;
      const predecessors = task.dependsOn.map(dep=>results.get(dep));
      if (predecessors.some(p=>!p?.finish)) continue;
      const start = predecessors.reduce((day,p)=>p!.finish! > day ? p!.finish! : day,stage.start);
      const finish = addDays(start,task.durationDays-1);
      results.set(id,{id,start,finish,dependsOn:task.dependsOn});
      pending.delete(id); changed = true;
    }
  }
  return defaults.map(task=>results.get(task.id) ?? {id:task.id,start:null,finish:null,dependsOn:task.dependsOn});
}
