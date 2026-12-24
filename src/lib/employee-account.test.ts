import { describe, expect, it, vi } from "vitest";
import { confirmEmployeeLink, findEmployeeAccount } from "./employee-account.server";

const account = { id:"user", email:"Employee@Company.test" };
const employee = { id:"staff", official_email:"employee@company.test", employment_status:"INVITED" };
describe("onboarding account lookup",()=>{
  it("continues after an API-capped page and normalizes case",async()=>{
    const listUsers=vi.fn().mockResolvedValueOnce({data:{users:[{id:"first"}],total:2,nextPage:2}})
      .mockResolvedValueOnce({data:{users:[account],total:2,nextPage:null}});
    expect(await findEmployeeAccount({listUsers},employee.official_email)).toEqual(account);
    expect(listUsers).toHaveBeenLastCalledWith({page:2,perPage:1000});
  });
  it("checks beyond the old twenty page ceiling when headers are missing",async()=>{
    const listUsers=vi.fn(async ({page})=>({data:{users:page<=21?[{id:String(page)}]:[]}}));
    expect(await findEmployeeAccount({listUsers} as any,employee.official_email)).toBeNull();
    expect(listUsers).toHaveBeenCalledTimes(22);
  });
  it.each([{data:{users:[{id:"first"}]}},{data:{users:[]}},{error:{message:"offline"}}])("rejects incomplete results %#",async last=>{
    const listUsers=vi.fn().mockResolvedValueOnce({data:{users:[{id:"first"}],total:2}}).mockResolvedValueOnce(last);
    await expect(findEmployeeAccount({listUsers},employee.official_email)).rejects.toThrow(/verify/);
  });
});
function fixture(data:unknown){
  const query={update:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),
    select:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data})};
  return {client:{from:vi.fn(()=>query)} as any,query};
}
it("links only the unchanged, still unlinked employee and preserves invitation status",async()=>{
  const {client,query}=fixture({id:"staff",user_id:"user",employment_status:"INVITED"});
  expect(await confirmEmployeeLink(client,employee,"user",false)).toBe(true);
  expect(query.eq.mock.calls).toEqual([["id","staff"],["official_email",employee.official_email],["employment_status","INVITED"]]);
  expect(query.is).toHaveBeenCalledWith("user_id",null);
});
it.each([null,{id:"staff",user_id:"other",employment_status:"ACTIVE"}])("rejects unconfirmed links %#",async data=>{
  expect(await confirmEmployeeLink(fixture(data).client,employee,"user",true)).toBe(false);
});
it.each(["SUSPENDED","EXITED"])("does not reactivate %s employees",async employment_status=>{
  const {client}=fixture(null);
  expect(await confirmEmployeeLink(client,{...employee,employment_status},"user",true)).toBe(false);
  expect(client.from).not.toHaveBeenCalled();
});
