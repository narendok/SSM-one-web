import {expect,it} from "vitest";
import {validateTaskSchedule, type ScheduleTask} from "./feasibility-task-schedule";
const stage={start:"2026-04-01",finish:"2026-04-10"};
const task=(id:string,start:string,finish:string,dependsOn:string[]=[]):ScheduleTask=>({id,start,finish,dependsOn});
it("accepts bounded schedules and same-day handoff", () => {
  expect(validateTaskSchedule(stage,[task("a","2026-04-01","2026-04-04"),task("b","2026-04-04","2026-04-10",["a"])])).toEqual([]);
});
it("reports missing dates, stage overflow and dependency conflicts", () => {
  const issues=validateTaskSchedule(stage,[task("a","2026-04-01","2026-04-08"),task("b","2026-04-05","2026-04-12",["a","missing"]),{id:"c",start:null,finish:null,dependsOn:[]}]);
  expect(issues).toEqual([{taskId:"b",reason:"outside_stage"},{taskId:"b",reason:"dependency_overlap"},{taskId:"b",reason:"missing_dependency"},{taskId:"c",reason:"missing_dates"}]);
});
it("rejects cycles and invalid calendar dates", () => {
  expect(validateTaskSchedule(stage,[task("a","2026-04-01","2026-04-02",["b"]),task("b","2026-04-02","2026-04-03",["a"])]).filter(i=>i.reason==="dependency_cycle")).toHaveLength(2);
  expect(validateTaskSchedule(stage,[task("a","2026-04-31","2026-05-01")])[0].reason).toBe("invalid_dates");
  expect(()=>validateTaskSchedule({start:"2026-04-10",finish:"2026-04-01"},[])).toThrow();
});

it("checks the enclosing phase as well as the stage", () => {
  expect(validateTaskSchedule(stage,[task("a","2026-04-01","2026-04-02")],{start:"2026-04-02",finish:"2026-04-30"}))
    .toEqual([{taskId:"a",reason:"outside_phase"}]);
  expect(()=>validateTaskSchedule(stage,[],{start:"2026-02-30",finish:"2026-04-30"})).toThrow("Invalid phase");
});
