/** @vitest-environment jsdom */
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { render,screen,cleanup } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import { ReservationReview } from "./ReservationReview";
const read=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({select:()=>{
  const q={eq:()=>q,maybeSingle:read};return q;
}})}}));
afterEach(cleanup);
function show(data:unknown){
  read.mockResolvedValue({data});
  render(<QueryClientProvider client={new QueryClient()}>
    <ReservationReview actor="a" order="o" item="i" reservation="r"/>
  </QueryClientProvider>);
}
const ok={reservation_id:"r",review_result:"LINE_CHECKS_PASSED",policy_revision:"p",document_revision:"d"};
it("keeps payment on hold after passing line checks",async()=>{
  show(ok);
  await screen.findByText(/Payment hold remains/);
  expect(screen.getByText(/Policy revision/)).toBeTruthy();
});
it.each([null,{...ok,policy_revision:null},{...ok,reservation_id:"other"},{...ok,review_result:"UNKNOWN"}])("fails closed on missing or conflicting evidence",async data=>{
  show(data);
  await screen.findByRole("alert");
  expect(screen.queryByText(/passed/)).toBeNull();
});
