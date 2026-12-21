/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResponseEntry } from "./ResponseEntry";

const { read, rpc } = vi.hoisted(() => ({read: vi.fn(), rpc: vi.fn()}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: read }) }) }) } }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: import("react").ReactNode }) => children,
}));
afterEach(() => { cleanup(); read.mockReset(); rpc.mockReset(); });
function show(status = "OPEN") {
  render(<QueryClientProvider client={new QueryClient()}>
    <ResponseEntry actorId="qa" row={{ id:"n", vendor_id:"v", updated_at:"rev", status }} />
  </QueryClientProvider>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Response evidence"));
}
it("pins the revision and checks the saved evidence", async () => {
  read.mockResolvedValueOnce({data:null}).mockResolvedValue({data:{ evidence_ref:"8D", containment:"Hold" }});
  rpc.mockResolvedValue({data:"n"});
  show();
  const fields = await screen.findAllByRole("textbox");
  fields.forEach((field,i) => fireEvent.change(field,{target:{value:["8D","Hold","Cause","Action"][i]}}));
  fireEvent.click(screen.getByText("Record response"));
  await screen.findByText(/Evidence reference · 8D/);
  expect(rpc).toHaveBeenCalledWith("record_supplier_response",{p_ncr:"n",p_vendor:"v",p_revision:"rev",
    p_reference:"8D",p_containment:"Hold",p_cause:"Cause",p_action:"Action"});
  expect(screen.queryByText("Record response")).toBeNull();
});
it("does not allow a write on failed read",async () => {
  read.mockResolvedValue({error:{code:"42501"}});
  show();
  await screen.findByRole("alert");
  expect(screen.queryByText("Record response")).toBeNull();
});
it("keeps closed records read-only",async () => {
  read.mockResolvedValue({data:null});
  show("CLOSED");
  await screen.findByText("No linked response evidence.");
  expect(screen.queryByText("Record response")).toBeNull();
});
