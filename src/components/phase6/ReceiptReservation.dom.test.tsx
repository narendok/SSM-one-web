/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReceiptReservation } from "./ReceiptReservation";
const {read,rpc}=vi.hoisted(()=>({read:vi.fn(),rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc,from:()=>({
  select:()=>({eq:()=>({eq:read})}),
})}}));
vi.mock("@/components/PermissionGate",()=>({PermissionGate:({children}:{children:import("react").ReactNode})=>children}));
afterEach(()=>{cleanup();read.mockReset();rpc.mockReset();});
const row = {id:"a",invoice_ref:"A",units:3,actor:"u",receipt_item_id:"r",hold_reason:"MATCH_REVIEW"};
function show(count=2){
  read.mockResolvedValue({count,data:[row,{...row,id:"b",receipt_item_id:"other",units:5}]});
  render(<QueryClientProvider client={new QueryClient()}>
    <ReceiptReservation actor="u" order="o" line="l" item="r" received={8} ordered={10} currency="INR"/>
  </QueryClientProvider>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Invoice reservations"));
}
async function submit(invoice="C",units="2"){
  fireEvent.change(await screen.findByLabelText("Supplier invoice reference"),{target:{value:invoice}});
  fireEvent.change(screen.getByLabelText("Reserve units"),{target:{value:units}});
  fireEvent.change(screen.getByLabelText("Invoice price (INR)"),{target:{value:"12.0001"}});
  fireEvent.click(screen.getByText("Reserve for review"));
}
it("checks the PO balance and duplicate reference before calling the server",async()=>{
  show();await submit("C","3");await screen.findByText(/Check invoice/);
  await submit(" a ");await screen.findByText(/already reserved/);
  expect(rpc).not.toHaveBeenCalled();
});
it("blocks entry on a truncated ledger",async()=>{
  show(3);await screen.findByRole("alert");
  expect(screen.queryByText("Reserve for review")).toBeNull();
});
it("does not report a successful write without a matching read",async()=>{
  show();rpc.mockResolvedValue({data:"c"});await submit();
  await screen.findByText(/not confirmed/);
});
it("preserves exact price and confirms the same request after readback",async()=>{
  show();
  rpc.mockImplementation(async (_,args)=>{
    read.mockResolvedValue({count:3,data:[row,{...row,id:"b",receipt_item_id:"other",units:5},
      {...row,id:"c",invoice_ref:"C",units:2,request_id:args.p_request,hold_reason:"PRICE_REVIEW"}]});
    return {data:"c"};
  });
  await submit();
  await screen.findByText(/Units reserved for review/);
  expect(rpc).toHaveBeenCalledWith("reserve_ap_receipt",expect.objectContaining({p_item:"r",p_order:"o",p_units:2,p_price:"12.0001"}));
  expect(screen.getByText(/PRICE REVIEW/)).toBeTruthy();
  expect(screen.queryByText("Reserve for review")).toBeNull();
});
