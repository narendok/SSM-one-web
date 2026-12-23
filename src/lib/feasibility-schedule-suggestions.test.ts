import {expect,it} from "vitest";
import {suggestTaskWindows} from "./feasibility-schedule-suggestions";
import {validateTaskSchedule} from "./feasibility-task-schedule";
const stage={start:"2026-04-01",finish:"2026-04-05"};
it("suggests dependency-aware dates without extending the stage",()=>{
  const rows=suggestTaskWindows(stage,[{id:"b",durationDays:5,dependsOn:["a"]},{id:"a",durationDays:3,dependsOn:[]}]);
  expect(rows[0]).toMatchObject({start:"2026-04-03",finish:"2026-04-07"});
  expect(validateTaskSchedule(stage,rows)).toContainEqual({taskId:"b",reason:"outside_stage"});
});
it("leaves missing defaults, dependencies and cycles unscheduled",()=>{
  const rows=suggestTaskWindows(stage,[{id:"a",durationDays:null,dependsOn:[]},{id:"b",durationDays:2,dependsOn:["a"]},{id:"c",durationDays:1,dependsOn:["c"]}]);
  expect(rows.every(row=>row.start===null && row.finish===null)).toBe(true);
});
