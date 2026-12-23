/** @vitest-environment jsdom */
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { cleanup,fireEvent,render,screen } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import { MilestoneEvidence } from "./MilestoneEvidence";

const {read,history}=vi.hoisted(()=>({read:vi.fn(),history:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:(name:string)=>({
  select:()=>({eq:(_:string,id:string)=>name==="payment_milestones"?
    {maybeSingle:()=>read(id)}:{order:()=>({order:()=>history(id)})}})
})}}));
const row={id:"m",status:"PAID",approved_by:"lead",approved_at:"2026-09-10",approval_notes:"Latest notes"};
const event={event_id:"e",milestone_id:"m",actor:"fin",recorded_at:"2026-09-11",event_type:"PAID",
  notes:"Paid",payment_reference:"UTR-1",evidence:[{reservation:"r",invoice:"inv",policy:"p",
    decision:"d",reviewer:"rev",outcome:"LINE_CHECKS_PASSED",exception:null,amount:10,currency:"INR"}]};
afterEach(()=>{cleanup();vi.unstubAllEnvs();read.mockReset();history.mockReset();});
function open(enabled=true){
  vi.stubEnv("VITE_AP_MILESTONE_HISTORY_ENABLED",String(enabled));
  render(<QueryClientProvider client={new QueryClient()}>
    <MilestoneEvidence actor="fin" id="m"/>
  </QueryClientProvider>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("View evidence"));
}
it("shows current notes without querying a pending table",async()=>{
  read.mockResolvedValue({data:row});open(false);
  await screen.findByText(/Latest notes/);
  expect(history).not.toHaveBeenCalled();
});
it("rejects a different milestone before reading history",async()=>{
  read.mockResolvedValue({data:{...row,id:"other"}});open();
  await screen.findByRole("alert");
  expect(history).not.toHaveBeenCalled();
  expect(screen.queryByText(/Latest notes/)).toBeNull();
});
it("keeps approval notes alongside the paid reference and source revisions",async()=>{
  read.mockResolvedValue({data:row});
  history.mockResolvedValue({count:2,data:[event,{...event,event_type:"APPROVED",event_id:"a",notes:"Original approval",payment_reference:null}]});
  open();
  await screen.findByText(/UTR-1/);
  expect(screen.getByText("Original approval")).toBeTruthy();
  expect(screen.getAllByText(/Invoice revision · inv/)).toHaveLength(2);
  expect(history).toHaveBeenCalledWith("m");
});
it.each(["truncated","wrong milestone"])("withholds %s history",async mode=>{
  read.mockResolvedValue({data:row});
  history.mockResolvedValue(mode==="truncated"?{count:2,data:[event]}:{count:1,data:[{...event,milestone_id:"other"}]});
  open();
  await screen.findByRole("alert");
  expect(screen.queryByText(/UTR-1/)).toBeNull();
});

it("displays the signed line, tax, QA and exception evidence from history",async()=>{
  read.mockResolvedValue({data:row});
  history.mockResolvedValue({count:1,data:[{...event,evidence:[{...event.evidence[0],
    outcome:"TAX_REVIEW",exception:"x",exception_source:{requester:"buyer",reason:"Rounding reviewed"},
    source:{invoice_ref:"INV77",line_ref:"9",units:2,unit_price:4,tax:2,approved_tax:1,
      tax_revision:"rev",po:"po",grn:"grn",inspection:"inspection",qa_reviewer:"qa",verified_by:"finance"}
  }]}]});
  open();
  await screen.findByText("Invoice INV77 · Line 9");
  expect(screen.getByText("Invoice tax 2 · Approved tax 1")).toBeTruthy();
  expect(screen.getByText(/QA reviewer · qa/)).toBeTruthy();
  expect(screen.getByText(/buyer · Rounding reviewed/)).toBeTruthy();
});
