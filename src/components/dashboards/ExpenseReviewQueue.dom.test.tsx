/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExpenseReviewQueue } from "./ExpenseReviewQueue";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
vi.mock("@tanstack/react-router",()=>({
  Link:({to,search,children}:any)=><a href={to+"?"+new URLSearchParams(search)}>{children}</a>,
}));
afterEach(()=>{cleanup();rpc.mockReset();});
const rows = Array.from({length:21},(_,i)=>({
  expense_id:"12345678-1234-4000-8000-"+String(i).padStart(12,"0"),
  expense_number:"REQ-"+i, next_stage:i===0?"MANAGER":"FINANCE",
}));
function view(compact=true) {
  const client = new QueryClient();
  const page=(id:string)=><QueryClientProvider client={client}>
    <ExpenseReviewQueue actorId={id} compact={compact}/>
  </QueryClientProvider>;
  const result=render(page("first"));
  return ()=>result.rerender(page("second"));
}
it("links only the first three assignments with the correct stages and no false exact total",async()=>{
  rpc.mockResolvedValue({data:rows});
  view();
  await screen.findByText(/20\+ assigned/);
  expect(screen.getByText("REQ-0").getAttribute("href")).toBe("/finance/expenses?expense="+rows[0].expense_id);
  screen.getByText("Manager review");
  expect(screen.getAllByText("Finance review")).toHaveLength(2);
  expect(screen.queryByText("REQ-3")).toBeNull();
  screen.getByText("View all assigned expense reviews");
});
it("keeps the lookahead row on the next page and resets pagination on account change",async()=>{
  rpc.mockResolvedValueOnce({data:rows}).mockResolvedValueOnce({data:rows.slice(20)}).mockResolvedValueOnce({data:[rows[1]]});
  const change=view(false);
  fireEvent.click(await screen.findByText("Next"));
  await screen.findByText("REQ-20");
  expect(rpc).toHaveBeenLastCalledWith("list_my_expense_reviews",{p_offset:20});
  change();
  expect(screen.queryByText("REQ-20")).toBeNull();
  await screen.findByText("REQ-1");
  expect(rpc).toHaveBeenLastCalledWith("list_my_expense_reviews",{p_offset:0});
});
it("distinguishes an unavailable service from a verified empty queue",async()=>{
  rpc.mockResolvedValueOnce({error:{code:"PGRST202"}}).mockResolvedValueOnce({data:[rows[0]]});
  view();
  await screen.findByText(/service unavailable/);
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("REQ-0");
});
it("rejects unknown decision stages",async()=>{
  rpc.mockResolvedValue({data:[{...rows[0],next_stage:"OTHER"}]});
  view();
  await screen.findByRole("alert");
  expect(screen.queryByText("Finance review")).toBeNull();
});
