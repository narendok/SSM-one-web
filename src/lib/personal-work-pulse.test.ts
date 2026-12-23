import {expect,it} from "vitest";
import {personalWorkPulse} from "./personal-work-pulse";
import type {ProjectTask} from "./tasks";
it("includes only open work assigned to the confirmed account",()=>{
  const base={id:"1",assignee_id:"member",assignee:{id:"member",email:"me@example.org"},status:"todo",priority:"medium",due_date:"2026-04-01"} as ProjectTask;
  const rows=[base,{...base,id:"2",status:"done"},{...base,id:"3",assignee_id:"other"},{...base,id:"4",status:"blocked",due_date:"2026-04-02"}] as ProjectTask[];
  const pulse=personalWorkPulse(rows," ME@example.org ","2026-04-02");
  expect(pulse.assigned.map(t=>t.id)).toEqual(["1","4"]);
  expect([pulse.overdue,pulse.dueToday,pulse.blocked]).toEqual([1,1,1]);
  expect(personalWorkPulse(rows,undefined,"2026-04-02").assigned).toEqual([]);
});
