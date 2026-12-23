import { suggestTaskWindows } from "@/lib/feasibility-schedule-suggestions";
import { readScheduleDraft, scheduleDraftKey, feasibilityScheduleDraftSchema } from "@/lib/feasibility-schedule-draft";
import { useState } from "react";
import { validateTaskSchedule } from "@/lib/feasibility-task-schedule";
import { Button } from "@/components/ui/button";

export function FeasibilitySchedulePreview(props: { actorId?: string; opportunityId?: string; revisionId?: string } = {}) {
  const { actorId, opportunityId, revisionId } = props;
  const key = actorId && opportunityId && revisionId ? scheduleDraftKey(actorId, opportunityId, revisionId) : null;
  return <ScheduleEditor key={key ?? "preview"} storageKey={key} />;
}
function ScheduleEditor({storageKey}: {storageKey: string | null}) {
  const [initial] = useState(() => storageKey && typeof window !== "undefined" ? readScheduleDraft(window.sessionStorage, storageKey) : null);
  const [notice, setNotice] = useState("");
  const [phaseStart,setPhaseStart]=useState(initial?.phaseStart ?? "");
  const [phaseFinish,setPhaseFinish]=useState(initial?.phaseFinish ?? "");
  const [start,setStart]=useState(initial?.start ?? "");
  const [finish,setFinish]=useState(initial?.finish ?? "");
  const [tasks,setTasks]=useState<Array<{id:string;start:string;finish:string;dependsOn:string;durationDays?:string}>>(initial?.tasks ?? [{id:"1",start:"",finish:"",dependsOn:""}]);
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
    <p className="text-xs text-muted-foreground">Check stage and phase boundaries and dependencies. Session drafts remain in this browser tab. Approved baselines require a separate recorded decision.</p>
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
      <label className="grid gap-1 text-xs">Duration (calendar days)
        <input className="w-28 rounded border bg-background p-2" type="number" min="1" max="36500"
          value={t.durationDays ?? ""} onChange={e=>setTasks(old=>old.map(row=>row.id===t.id?{...row,durationDays:e.target.value}:row))} />
      </label>
      <Button type="button" variant="outline" size="sm" onClick={()=>setTasks(old=>old.filter(row=>row.id!==t.id))}>Remove</Button>
    </div>)}
    <Button type="button" variant="outline" size="sm" onClick={()=>setTasks(old=>[...old,{id:String(Math.max(0,...old.map(t=>Number(t.id)))+1),start:"",finish:"",dependsOn:""}])}>Add task</Button>
    <Button type="button" variant="outline" disabled={!start || !finish} onClick={() => {
      try {
        const suggestions = suggestTaskWindows({start,finish}, tasks.map(t=>({
          id:t.id, durationDays:t.durationDays ? Number(t.durationDays) : null,
          dependsOn:t.dependsOn.split(",").map(x=>x.trim()).filter(Boolean),
        })));
        setTasks(old=>old.map(t=>{
          const suggestion=suggestions.find(row=>row.id===t.id);
          return suggestion?.start && suggestion.finish ? {...t,start:suggestion.start,finish:suggestion.finish} : t;
        }));
        setNotice("Suggested dates applied for tasks with complete duration and dependency inputs. Review before saving.");
      } catch { setNotice("Check the stage dates and task inputs."); }
    }}>Suggest task dates</Button>
    {storageKey && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => {
        const draft = feasibilityScheduleDraftSchema.safeParse({phaseStart,phaseFinish,start,finish,tasks});
        if (!draft.success) { setNotice("Check draft fields before saving."); return; }
        try { window.sessionStorage.setItem(storageKey, JSON.stringify(draft.data)); setNotice("Session draft saved."); }
        catch { setNotice("Session storage is unavailable."); }
      }}>Save session draft</Button>
      <Button type="button" variant="outline" onClick={() => {
        try { window.sessionStorage.removeItem(storageKey); setNotice("Saved session draft removed."); }
        catch { setNotice("Session storage is unavailable."); }
      }}>Remove saved draft</Button>
    </div>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {Boolean(phaseStart) !== Boolean(phaseFinish) && <p role="alert">Enter both phase dates to check the phase boundary.</p>}
    {result && phaseStart && phaseFinish && (result.length ? <ul role="alert" className="text-sm text-destructive">{result.map((issue,i)=><li key={i}>{issue}</li>)}</ul> : <p role="status" className="text-sm">Task dates fit the stage window.</p>)}
  </section>;
}
