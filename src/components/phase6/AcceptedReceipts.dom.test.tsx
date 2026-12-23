/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AcceptedReceipts } from "./AcceptedReceipts";
const state = vi.hoisted(() => ({rpc: vi.fn(), actor:"fin"}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {rpc:state.rpc}}));
vi.mock("@/hooks/useAuth", () => ({useAuth:()=>({user: {id:state.actor}})}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({search,children}:{search:{order:string};children:React.ReactNode}) => <a href={search.order}>{children}</a>,
}));
afterEach(()=>{ cleanup(); state.rpc.mockReset();state.actor="fin"; });
const rows=Array.from({length:21},(_,i)=>({item_id:String(i),po_id:"id-"+i,po_number:"PO-"+i,
  grn_number:"GRN-"+i,mpn:"M",lot_number:"L",accepted_at:"2026-01-01",remaining:2,accepted_units:3}));
it("links to the correct order, paginates and clears evidence on actor changes",async()=>{
  state.rpc.mockResolvedValueOnce({data:rows}).mockResolvedValueOnce({data:rows.slice(20)}).mockResolvedValueOnce({error:{code:"42501"}});
  const client=new QueryClient();
  const show=()=> <QueryClientProvider client={client}><AcceptedReceipts /></QueryClientProvider>;
  const view=render(show());
  expect((await screen.findByText("Review PO-0")).getAttribute("href")).toBe("id-0");
  expect(screen.queryByText("Review PO-20")).toBeNull();
  fireEvent.click(screen.getByText("Next"));
  await screen.findByText("Review PO-20");
  expect(screen.getByText("2 of 3 units unreserved")).toBeTruthy();
  expect(state.rpc).toHaveBeenLastCalledWith("pending_ap_receipts",{p_offset:20});
  state.actor="other";
  view.rerender(show());
  expect(screen.queryByText("Review PO-20")).toBeNull();
  await screen.findByRole("alert");
  expect(screen.queryByText("No outstanding handoffs.")).toBeNull();
});
