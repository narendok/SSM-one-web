import {expect,it,vi} from "vitest";
import {collectPages,readMilestones} from "./readMilestones";
const {range,eq,order,read}=vi.hoisted(()=>({range:vi.fn(),eq:vi.fn(),order:vi.fn(),read:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({select:()=>{
 const builder={order:(...args:unknown[])=>{order(...args);return builder;},
 range:(...args:unknown[])=>{range(...args);return builder;},
 eq:(...args:unknown[])=>{eq(...args);return builder;},
 abortSignal:read};
 return builder;
}})}}));
it("retains both filters and stable ordering across server-capped pages",async()=>{
 const signal=new AbortController().signal;
 read.mockResolvedValueOnce({data:[{id:"a"},{id:"b"}],count:3})
   .mockResolvedValueOnce({data:[{id:"c"}],count:3});
 expect((await readMilestones("APPROVED","po",signal)).map(r=>r.id)).toEqual(["a","b","c"]);
 expect(range.mock.calls).toEqual([[0,499],[2,501]]);
 expect(eq.mock.calls).toEqual([["status","APPROVED"],["po_id","po"],["status","APPROVED"],["po_id","po"]]);
 expect(order.mock.calls.map(c=>c[0])).toEqual(["created_at","id","created_at","id"]);
 expect(read.mock.calls).toEqual([[signal],[signal]]);
});
it("reads 1201 milestones without losing the final partial page",async()=>{
 const all=Array.from({length:1201},(_,i)=>({id:String(i)}));
 expect(await collectPages(async offset=>({data:all.slice(offset,offset+500),count:all.length}))).toEqual(all);
});
it.each(["duplicate","empty","changed","error"])("rejects a %s second page instead of returning incomplete totals",async mode=>{
 await expect(collectPages(async offset=>{
   if(!offset)return {data:[{id:"first"}],count:2};
   if(mode==="error")throw new Error("offline");
   return {data:mode==="empty"?[]:[{id:mode==="duplicate"?"first":"next"}],count:mode==="changed"?3:2};
 })).rejects.toThrow();
});
it("allows a confirmed empty selection",async()=>{
 expect(await collectPages(async()=>({data:[],count:0}))).toEqual([]);
});
