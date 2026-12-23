/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Reinspection } from "./Reinspection";
const { read, rpc } = vi.hoisted(() => ({read: vi.fn(), rpc: vi.fn()}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {rpc,
  from: () => ({select: () => ({eq: () => ({order: read})})})}}));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: {children: React.ReactNode}) => children,
}));
afterEach(() => {cleanup();read.mockReset();rpc.mockReset()});
function show(status="OPEN") {
  render(<QueryClientProvider client={new QueryClient()}>
    <Reinspection actorId="qa" row={{id:"n",inspection_id:"i",vendor_id:"v",updated_at:"r",status}} />
  </QueryClientProvider>);
}
const failed = {id:"1",report_ref:"QA1",outcome:"FAIL",findings:"Faulty",recorded_at:"2026-01-01"};
it("requires explicit findings, links the prior report and reads back before showing a pass",async()=>{
  read.mockResolvedValueOnce({data:[failed]}).mockResolvedValue({data:[{...failed,id:"2",report_ref:"QA2",outcome:"PASS",findings:"Good"},failed]});
  rpc.mockResolvedValue({data:"2"});
  show();
  await screen.findByText("Faulty");
  fireEvent.click(screen.getByText("Record re-inspection"));
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Report reference"),{target:{value:"QA2"}});
  fireEvent.change(screen.getByLabelText("Observed findings"),{target:{value:"Good"}});
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"PASS"}});
  fireEvent.click(screen.getByText("Record re-inspection"));
  await screen.findByText(/PASS · QA2/);
  expect(rpc).toHaveBeenCalledWith("record_supplier_reinspection",{p_ncr:"n",p_vendor:"v",p_revision:"r",
    p_previous:"1",p_inspection:"i",p_report:"QA2",p_findings:"Good",p_outcome:"PASS"});
  expect(screen.queryByText("Record re-inspection")).toBeNull();
});
it("keeps closed reports read only",async()=>{
  read.mockResolvedValue({data:[failed]});show("CLOSED");
  await screen.findByText("Faulty");
  expect(screen.queryByText("Record re-inspection")).toBeNull();
});
it("blocks writes when evidence cannot be loaded",async()=>{
  read.mockResolvedValue({error:true});show();
  await screen.findByRole("alert");
  expect(screen.queryByText("Record re-inspection")).toBeNull();
});
it("only submits verification after QA authority is confirmed",async()=>{
  read.mockResolvedValue({data:[{...failed,id:"2",outcome:"PASS"}]});
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:"n"});
  show();
  fireEvent.click(await screen.findByText("Verify corrective action"));
  await screen.findByText(/Refresh the NCR to confirm/);
  expect(rpc).toHaveBeenLastCalledWith("verify_supplier_action",{p_ncr:"n",p_pass:"2",p_revision:"r"});
});
it("keeps a passing report read-only for an ineligible reviewer",async()=>{
  read.mockResolvedValue({data:[{...failed,id:"2",outcome:"PASS"}]});
  rpc.mockResolvedValue({data:false});
  show();
  await screen.findByText("Independent QA lead review required.");
  expect(screen.queryByText("Verify corrective action")).toBeNull();
});
