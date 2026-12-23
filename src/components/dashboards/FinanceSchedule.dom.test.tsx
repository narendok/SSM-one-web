/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceSchedule } from "./FinanceSchedule";

const state = vi.hoisted(() => ({ allowed: true, from: vi.fn(), statuses: vi.fn(), read: vi.fn(), navigate: vi.fn() }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({permission, children}: any) => state.allowed && permission === "finance.view" ? children : null,
}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:state.from}}));
vi.mock("@tanstack/react-router", () => ({useNavigate: () => state.navigate}));
afterEach(() => { cleanup(); vi.resetAllMocks(); state.allowed = true; });
function mount() {
  state.from.mockReturnValue({select:()=>({in:state.statuses})});
  state.statuses.mockReturnValue({order:()=>({range:()=>({abortSignal:state.read})})});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><FinanceSchedule actor="lead" /></QueryClientProvider>);
}
it("does not read amounts without finance access", () => {
  state.allowed = false;
  mount();
  expect(state.from).not.toHaveBeenCalled();
});
it("groups the full schedule by currency and opens the matching payment filter", async () => {
  const row = { status:"APPROVED", due_date:new Date().toISOString().slice(0,10), amount:15 };
  state.read.mockResolvedValueOnce({count:3,data:[{...row,id:"1",currency:"INR"}]})
    .mockResolvedValueOnce({count:3,data:[{...row,id:"2",currency:"USD"},{...row,id:"3",currency:"INR",status:"BLOCKED"}]});
  mount();
  await screen.findByText("INR 15 · USD 15");
  expect(state.statuses).toHaveBeenCalledWith("status",["APPROVED","BLOCKED"]);
  for (const schedule of ["Approved today","Blocked"]) {
    fireEvent.click(screen.getByText(schedule));
    expect(state.navigate).toHaveBeenLastCalledWith({to:"/finance/payment-plans",search:{schedule,order:undefined,status:undefined}});
  }
});
it("does not show a partial total after a failed page", async () => {
  state.read.mockResolvedValueOnce({count:2,data:[{id:"1",status:"BLOCKED",currency:"USD",amount:15}]})
    .mockResolvedValueOnce({error:{}});
  mount();
  await screen.findByRole("alert");
  expect(screen.queryByText("USD 15")).toBeNull();
});
