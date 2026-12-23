/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SupplierRisk, useSupplierRisk } from "./SupplierRisk";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({supabase: {rpc}}));
afterEach(() => { cleanup(); rpc.mockReset(); });
function Test({ actor }: {actor?:string}) {
  const query = useSupplierRisk(actor,Array.from({length:101},(_,i)=>String(i)));
  if (query.isError) return <span>Unknown</span>;
  return <><SupplierRisk count={query.data?.["100"]} /><SupplierRisk count={query.data?.other} /></>;
}
it("batches vendor reads and isolates actor changes",async()=>{
  rpc.mockResolvedValueOnce({data:[{vendor_id:"other",open_count:4}]}).mockResolvedValueOnce({data:[{vendor_id:"100",open_count:2}]}).mockResolvedValueOnce({error:true});
  const client=new QueryClient();
  const show=(actor?:string)=><QueryClientProvider client={client}><Test actor={actor}/></QueryClientProvider>;
  const view=render(show());
  expect(rpc).not.toHaveBeenCalled();
  view.rerender(show("buyer"));
  await screen.findByText(/2 open claims/);
  expect(screen.queryByText(/4 open claims/)).toBeNull();
  expect(rpc).toHaveBeenLastCalledWith("supplier_review_flags",{p_vendors:["100"]});
  view.rerender(show("other"));
  expect(screen.queryByText(/2 open claims/)).toBeNull();
  await screen.findByText("Unknown");
});
