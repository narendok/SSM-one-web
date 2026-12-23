import { useState } from "react";
import { validateTaskSchedule } from "@/lib/feasibility-task-schedule";
import { Button } from "@/components/ui/button";

export function FeasibilitySchedulePreview() {
  const [phaseStart,setPhaseStart]=useState("");
  const [phaseFinish,setPhaseFinish]=useState("");
  const [start,setStart]=useState("");
  const [finish,setFinish]=useState("");
  const [tasks,setTasks]=useState([{id:"1",start:"",finish:"",dependsOn:""}]);
  let result: string[] | null = null;
  try {
    if (start && finish) {
      const rows = tasks.map(t => ({
        ...t, start: t.start || null, finish: t.finish || null,
        dependsOn: t.dependsOn.split(",").map(x => x.trim()).filter(Boolean),
      }));
      result = validateTaskSchedule(
        { start, finish }, rows, phaseStart && phaseFinish ? { start: phaseStart, finish: phaseFinish } : undefined,
      ).map(issue => "Task " + issue.taskId + ": " + issue.reason.replaceAll("_", " "));
    }
  } catch (error) { result=[error instanceof Error ? error.message : "Invalid schedule"]; }
  return <section className="mt-4 space-y-3 border-t pt-4">
    <h4 className="font-medium">Feasibility schedule preview</h4>
    <p className="text-xs text-muted-foreground">Local planning only. Enter the stage window and task dates to check boundaries and dependencies. No baseline is saved.</p>
    <div className="flex flex-wrap gap-3">
      <label className="grid gap-1 text-sm">Phase start<input className="rounded border bg-background p-2" type="date" value={phaseStart} onChange={e=>setPhaseStart(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Phase finish<input className="rounded border bg-background p-2" type="date" value={phaseFinish} onChange={e=>setPhaseFinish(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Stage start<input className="rounded border bg-background p-2" type="date" value={start} onChange={e=>setStart(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">Stage finish<input className="rounded border bg-background p-2" type="date" value={finish} onChange={e=>setFinish(e.target.value)} /></label>
    </div>
    {tasks.map(t=><div key={t.id} className="flex flex-wrap items-end gap-2 border-l-2 pl-3">
      <span className="text-sm">Task {t.id}</span>
      {(["start","finish","dependsOn"] as const).map(field=><label key={field} className="grid gap-1 text-xs">{field === "dependsOn" ? "Predecessor IDs" : field}
        <input className="rounded border bg-background p-2" type={field === "dependsOn" ? "text" : "date"} value={t[field]} onChange={e=>setTasks(old=>old.map(row=>row.id===t.id?{...row,[field]:e.target.value}:row))} />
      </label>)}
      <Button type="button" variant="outline" size="sm" onClick={()=>setTasks(old=>old.filter(row=>row.id!==t.id))}>Remove</Button>
    </div>)}
    <Button type="button" variant="outline" size="sm" onClick={()=>setTasks(old=>[...old,{id:String(Math.max(0,...old.map(t=>Number(t.id)))+1),start:"",finish:"",dependsOn:""}])}>Add task</Button>
    {Boolean(phaseStart) !== Boolean(phaseFinish) && <p role="alert">Enter both phase dates to check the phase boundary.</p>}
    {result && phaseStart && phaseFinish && (result.length ? <ul role="alert" className="text-sm text-destructive">{result.map((issue,i)=><li key={i}>{issue}</li>)}</ul> : <p role="status" className="text-sm">Task dates fit the stage window.</p>)}
  </section>;
}
