/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MyRecentExpenses, expenseProgress } from "./MyRecentExpenses";

const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
vi.mock("@tanstack/react-router",()=>({
  Link:({to,search,children}:any)=><a href={to+"?"+new URLSearchParams(search)}>{children}</a>,
}));
afterEach(()=>{cleanup();rpc.mockReset();});
const row = {expense_id:"12345678-1234-4000-8000-000000000001",expense_number:"E1",
 request_status:"SUBMITTED",manager_decision:null,finance_decision:null,settled_on:null};
it("separates review, approval, rejection and settlement",()=>{
  expect(expenseProgress(row)).toMatch(/Manager review pending/);
  const manager = {...row,manager_decision:"APPROVED" as const};
  expect(expenseProgress(manager)).toMatch(/Awaiting Finance/);
  expect(expenseProgress({...manager,request_status:"REJECTED",finance_decision:"REJECTED"})).toBe("Rejected by Finance");
  const approved = {...manager,request_status:"APPROVED",finance_decision:"APPROVED" as const};
  expect(expenseProgress(approved)).toMatch(/No payment recorded/);
  expect(expenseProgress({...approved,settled_on:"2026-09-01"})).toMatch(/Payment recorded/);
  expect(expenseProgress({...row,settled_on:"2026-09-01"})).toMatch(/Check approval/);
});
it("links to the requester scope and removes prior account rows on switch",async()=>{
  rpc.mockResolvedValueOnce({data:[row]}).mockResolvedValueOnce({data:[]});
  const client=new QueryClient();
  const page=(actorId:string)=><QueryClientProvider client={client}><MyRecentExpenses actorId={actorId}/></QueryClientProvider>;
  const view=render(page("first"));
  expect((await screen.findByText("E1")).getAttribute("href")).toContain("expense="+row.expense_id+"&mine=true");
  expect(rpc).toHaveBeenCalledWith("my_recent_expenses");
  view.rerender(page("second"));
  expect(screen.queryByText("E1")).toBeNull();
  await screen.findByText("No requests found.");
});
it("keeps the personal register accessible without the summary function",async()=>{
  rpc.mockResolvedValueOnce({error:{code:"PGRST202"}});
  render(<QueryClientProvider client={new QueryClient()}><MyRecentExpenses actorId="actor"/></QueryClientProvider>);
  await screen.findByText(/summary unavailable/);
  expect(screen.getByText("View my requests").getAttribute("href")).toBe("/finance/expenses?mine=true");
});
