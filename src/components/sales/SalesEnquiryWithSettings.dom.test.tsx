/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SalesEnquiryWithSettings } from "./SalesEnquiryWithSettings";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("./SalesIntakeDialogs", () => ({
  EnquiryDialog: ({ policy, retryPolicy }: {policy?: {groups: number[]}; retryPolicy: React.ReactNode}) =>
    <div>{policy?.groups.join(",")}{retryPolicy}</div>,
}));
afterEach(cleanup);
const page = () => render(<SalesEnquiryWithSettings actor="seller" open customers={[]} contacts={[]} employees={[]} onOpenChange={vi.fn()} />);
it("uses all groups when the RPC has not been installed", async () => {
  rpc.mockResolvedValueOnce({error:{code:"PGRST202"}});
  page();
  await screen.findByText("1,2,3,4,5,6,7");
});
it("retries denied reads without guessing a policy", async () => {
  rpc.mockResolvedValueOnce({error:{code:"42501"}}).mockResolvedValueOnce({data:{revision:3,groups:[2,6]}});
  page();
  fireEvent.click(await screen.findByText("Retry intake settings"));
  await screen.findByText("2,6");
  expect(rpc).toHaveBeenLastCalledWith("sales_intake_settings", {p_action:"effective"});
});
