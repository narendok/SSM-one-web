/** @vitest-environment jsdom */
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {ExceptionRequest} from "./ExceptionRequest";
const {read,rpc}=vi.hoisted(()=>({read:vi.fn(),rpc:vi.fn()}));
vi.mock("@/components/PermissionGate",()=>({PermissionGate:({children}:{children:import("react").ReactNode})=>children}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc,from:()=>({select:()=>{
  const q={eq:()=>q,maybeSingle:read};return q;
}})}}));
afterEach(()=>{cleanup();read.mockReset();rpc.mockReset();});
async function show(){
  read.mockResolvedValueOnce({data:null});
  rpc.mockResolvedValue({data:"id1"});
  render(<QueryClientProvider client={new QueryClient()}>
    <ExceptionRequest actor="qa" reservation="r" document="d" policy="p" result="PRICE_REVIEW"/>
  </QueryClientProvider>);
  const button=await screen.findByText("Record exception request");
  fireEvent.click(button);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Reason for exception"),{target:{value:" freight "}});
  fireEvent.click(button);
}
it("pins evidence and shows the saved request without clearing the hold",async()=>{
  read.mockResolvedValue({data:{id:"id1",reason:"freight",requester:"qa"}});
  await show();
  await screen.findByText(/Payment remains on hold/);
  expect(rpc).toHaveBeenCalledWith("request_ap_exception",{p_reservation:"r",p_document:"d",p_policy:"p",p_result:"PRICE_REVIEW",p_reason:"freight"});
  expect(screen.queryByRole("alert")).toBeNull();
});
it("warns on missing readback",async()=>{
  read.mockResolvedValue({data:null});await show();await screen.findByRole("alert");
});
