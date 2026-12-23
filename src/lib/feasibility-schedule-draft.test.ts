import {expect,it} from "vitest";
import {readScheduleDraft,scheduleDraftKey} from "./feasibility-schedule-draft";
it("scopes drafts to actor, opportunity and revision and rejects malformed data",()=>{
  const key=scheduleDraftKey("a","o","r");
  expect(key).not.toBe(scheduleDraftKey("a","o","r2"));
  const draft={phaseStart:"",phaseFinish:"",start:"2026-04-01",finish:"2026-04-10",tasks:[{id:"1",start:"",finish:"",dependsOn:""}]};
  expect(readScheduleDraft({getItem:()=>JSON.stringify(draft)},key)).toEqual(draft);
  expect(readScheduleDraft({getItem:()=>"{bad"},key)).toBeNull();
  expect(readScheduleDraft({getItem:()=>JSON.stringify({...draft,tasks:"bad"})},key)).toBeNull();
});
