/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExpenseYearDashboard } from "./ExpenseYearDashboard";
import { financialYearRange } from "@/lib/financial-year";

const state = vi.hoisted(() => ({ allowed:true, rpc:vi.fn() }));
vi.mock("@/components/PermissionGate",()=>({
  PermissionGate: ({permission,children}:any)=>state.allowed && permission==="finance.edit" ? children : null,
}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:state.rpc}}));
vi.mock("@tanstack/react-router",()=>({
  Link:({to,search,children}:any)=><a href={to+"?"+new URLSearchParams(search)}>{children}</a>,
}));
afterEach(()=>{cleanup();vi.resetAllMocks();state.allowed=true;});
const row = {currency:"INR",approved_count:3,approved_amount:150,settled_count:1,settled_amount:40};
function mount(data: unknown) {
  state.rpc.mockResolvedValue({data,error:null});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><ExpenseYearDashboard actorId="finance"/></QueryClientProvider>);
}
it("requires finance edit to fetch the report",()=>{
  state.allowed=false;
  mount([row]);
  expect(state.rpc).not.toHaveBeenCalled();
});
it("separates approvals from settlements and carries the chosen fiscal year to expenses",async()=>{
  mount([row]);
  await screen.findByText(/150\.00 \(3\)/);
  screen.getByText(/40\.00 \(1\)/);
  fireEvent.change(screen.getByLabelText("Start month"),{target:{value:"7"}});
  fireEvent.click(screen.getByText("Previous financial year"));
  const {from,through}=financialYearRange(7,-1);
  await waitFor(()=>expect(state.rpc).toHaveBeenLastCalledWith("get_finance_expense_period_totals",{p_from:from,p_through:through}));
  expect(screen.getByRole("link").getAttribute("href")).toBe("/finance/expenses?fiscalMonth=7&yearOffset=-1");
});
it("distinguishes an empty period from missing data",async()=>{
  mount([]);
  await screen.findByText(/No approvals or settlements/);
});
it.each([null, [row,row], [{...row,settled_amount:null}]].map(data=>({data})))("fails closed on ambiguous totals",async({data})=>{
  mount(data);
  await screen.findByRole("alert");
  expect(screen.queryByRole("table")).toBeNull();
});
