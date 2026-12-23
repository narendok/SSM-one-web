/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SettlementReview } from "./SettlementReview";
const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
afterEach(()=>{cleanup();rpc.mockReset()});
const row={assignment:"aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",matrix:"bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb",
  details:{reservation:"r",document:"d",policy:"p",result:"TAX_REVIEW",milestone:"m",amount:25,currency:"INR",
    invoice:"INV",line:"1",units:2,unit_price:10,po_price:10,tax:5,approved_tax:4,reason:"Revised rate"}};
function show(policy="p"){
  render(<QueryClientProvider client={new QueryClient()}>
    <SettlementReview actor="a" reservation="r" document="d" policy={policy} result="TAX_REVIEW" />
  </QueryClientProvider>);
}
it("submits only reviewed identifiers and keeps payment separate",async()=>{
  rpc.mockResolvedValueOnce({data:[row]}).mockResolvedValueOnce({data:row.assignment}).mockResolvedValue({data:[]});
  show();
  await screen.findByText(/Revised rate/);
  fireEvent.click(screen.getByText("Clear reviewed exception"));
  await screen.findByText(/Payment approval remains separate/);
  expect(rpc).toHaveBeenCalledWith("clear_ap_assignment",{p_reservation:"r",p_assignment:row.assignment,p_matrix:row.matrix});
});
it("withholds stale evidence",async()=>{
  rpc.mockResolvedValue({data:[row]});show("new");
  await screen.findByRole("alert");
  expect(screen.queryByText(/Revised rate/)).toBeNull();
});
it("keeps unassigned reviews read only",async()=>{
  rpc.mockResolvedValue({data:[]});show();
  await screen.findByText(/No pending clearance/);
  expect(screen.queryByRole("button")).toBeNull();
});
