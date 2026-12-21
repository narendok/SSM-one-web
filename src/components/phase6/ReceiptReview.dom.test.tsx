/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReceiptReview } from "./ReceiptReview";

const read = vi.hoisted(()=>vi.fn());
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:"finance"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({
  select:()=>({eq:()=>({maybeSingle:read})}),
})}}));
afterEach(()=>{cleanup();read.mockReset();});
function show(data:unknown){
  read.mockResolvedValue({data});
  render(<QueryClientProvider client={new QueryClient()}><ReceiptReview order="po" /></QueryClientProvider>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Review PO and inspection quantities"));
}
function fixture(){
  const check={grn_id:"g",vendor_id:"v",disposition_by:"qa",disposition_at:"2026-09-01",status:"ACCEPTED"};
  return {id:"po",currency:"INR",status:"SENT",po_number:"PO-1",vendor_id:"v",approved_by:"buyer",approved_at:"2026-08-01",
    lines:[{id:"line",component_id:"part",quantity_ordered:100,unit_cost:20,mpn:"IC"}],
    receipts:[{id:"g",grn_number:"GRN-1",vendor_invoice_number:"INV-2",
      items:["ACCEPTED","REJECTED","HOLD"].map((status,i)=>({id:String(i),po_item_id:"line",component_id:"part",
        quantity_received:10+i,quantity_rejected:i===0?2:0,checks:{...check,status}}))}]};
}
it("separates receipt rejects from QA rejects and held lots",async()=>{
  show(fixture());
  await screen.findByText("QA accepted 10");
  fireEvent.click(screen.getByText(/PO line line/));
  fireEvent.change(screen.getByLabelText("Previously billed units"), {target:{value:"8"}});
  fireEvent.change(screen.getByLabelText("Invoice units"), {target:{value:"3"}});
  expect(screen.getByText(/exceeds remaining 2/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Invoice units"), {target:{value:"2"}});
  fireEvent.change(screen.getByLabelText("Unit price (INR)"), {target:{value:"20"}});
  expect(screen.getByText(/after this line: 0/)).toBeTruthy();
  expect(screen.getByText("Rejected at receipt 2")).toBeTruthy();
  expect(screen.getByText(/QA rejected · Exclude/)).toBeTruthy();
  expect(screen.getByText(/Quality hold · Exclude/)).toBeTruthy();
});
it.each(["missing","multiple","vendor","receipt","part","unsigned","excess"])("excludes %s evidence",async key=>{
  const data=fixture();
  const item=data.receipts[0].items[0];
  if(key==="missing") Object.assign(item,{checks:null});
  if(key==="multiple") Object.assign(item,{checks:[item.checks,item.checks]});
  if(key==="vendor") item.checks.vendor_id="other";
  if(key==="receipt") item.checks.grn_id="other";
  if(key==="part") item.component_id="other";
  if(key==="unsigned") item.checks.disposition_by="";
  if(key==="excess") item.quantity_received=110;
  show(data);
  await screen.findByText(/Supplier invoice INV-2/);
  expect(screen.queryByText(/QA accepted/)).toBeNull();
  expect(screen.getAllByText(/Exclude from match/)).toHaveLength(3);
});
it("distinguishes inaccessible data from an empty list", async()=>{
  show(null);
  await screen.findByRole("alert");
  expect(screen.queryByText(/No accessible receipts/)).toBeNull();
});
