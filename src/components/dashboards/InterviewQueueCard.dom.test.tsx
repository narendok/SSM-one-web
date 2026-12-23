/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewQueueCard } from "./InterviewQueueCard";

const state = vi.hoisted(()=>({allowed:true,from:vi.fn(),read:vi.fn()}));
vi.mock("@/components/PermissionGate",()=>({
  PermissionGate:({permission,children}:any)=>state.allowed && permission==="recruitment.manage" ? children : null,
}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:state.from}}));
vi.mock("@tanstack/react-router",()=>({
  Link:({to,search,children}:any)=><a href={to+"?"+new URLSearchParams(search)}>{children}</a>,
}));
afterEach(()=>{cleanup();vi.resetAllMocks();state.allowed=true;});
function mount(){
  const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lt:vi.fn().mockReturnThis(),
    order:vi.fn().mockReturnThis(),range:vi.fn().mockReturnThis(),abortSignal:state.read};
  state.from.mockReturnValue(chain);
  render(<QueryClientProvider client={new QueryClient()}><InterviewQueueCard actorId="hr"/></QueryClientProvider>);
  return chain;
}
it("keeps the query behind recruitment access",()=>{
  state.allowed=false;
  mount();
  expect(state.from).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it("deduplicates across pages and opens the past-round filter",async()=>{
  const row={application_id:"a",application:{id:"a",stage:"interview",status:"active"},
    status:"scheduled",scheduled_for:"2020-01-01T00:00Z"};
  for (const id of ["r1","r2"]) state.read.mockResolvedValueOnce({count:2,data:[{...row,id}]});
  const chain=mount();
  await screen.findByText("1");
  expect(chain.range).toHaveBeenLastCalledWith(1,250);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/hr/recruitment?queue=interviews");
});
