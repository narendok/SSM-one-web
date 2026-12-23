import {it,expect} from "vitest";
import {pendingRounds} from "./pending-interviews";
const now=Date.parse("2026-09-20T12:00Z");
const app={id:"a",stage:"interview",status:"active"};
const round={application_id:"a",status:"scheduled",scheduled_for:"2026-09-20T10:00Z"};
it("counts each active application once and selects its oldest outstanding round",()=>{
  const earlier={...round,scheduled_for:"2026-09-20T09:00Z"};
  const rows=pendingRounds([app],[round,earlier,{...round,application_id:"missing"}],now);
  expect([...rows.values()]).toEqual([earlier]);
});
it.each(["hired","withdrawn","rejected"])("excludes %s in either stage or status",value=>{
  expect(pendingRounds([{...app,stage:value}],[round],now).size).toBe(0);
  expect(pendingRounds([{...app,status:value}],[round],now).size).toBe(0);
});
it("ignores future, unscheduled, cancelled and completed rounds",()=>{
  expect(pendingRounds([app],[{...round,scheduled_for:null},{...round,scheduled_for:"2026-09-20T12:00Z"},
    {...round,status:"cancelled"},{...round,status:"completed"}],now).size).toBe(0);
});
