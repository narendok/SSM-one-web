/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SupplierMetrics } from "./SupplierMetrics";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({supabase: {rpc}}));
afterEach(() => {cleanup();rpc.mockReset()});
function show() {
  render(<QueryClientProvider client={new QueryClient()}><SupplierMetrics actorId="lead" /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Monthly supplier scorecard"));
}
it("shows eligible denominators and changes reporting period",async()=>{
  rpc.mockResolvedValueOnce({data:[{vendor_id:"v",vendor_name:"Parts",receipts:4,dated:3,on_time:2,
    measured:1,inspected:250,defective:1,lots:3,accepted:1,rejected:1,claims:1,responded:0,within_sla:0,overdue:1,verified:0}]}).mockResolvedValueOnce({data:[]});
  show();
  await screen.findByText("Parts");
  expect(screen.getByText("4000.0")).toBeTruthy();
  expect(screen.getByText("1 of 2 decided lots measured")).toBeTruthy();
  expect(screen.getByText("66.7% (2/3)")).toBeTruthy();
  expect(screen.getByText("50.0% (1/2)")).toBeTruthy();
  expect(screen.getByText("No eligible records")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Reporting month/),{target:{value:"2020-03"}});
  await screen.findByText(/No receipts/);
  expect(rpc).toHaveBeenLastCalledWith("supplier_month_metrics",{p_month:"2020-03-01"});
  expect(screen.queryByText("Parts")).toBeNull();
});
it("reports access denial without displaying zero scores",async()=>{
  rpc.mockResolvedValue({error:{code:"42501"}});
  show();
  await screen.findByText(/Available to assigned Purchase/);
  expect(screen.queryByRole("table")).toBeNull();
});
