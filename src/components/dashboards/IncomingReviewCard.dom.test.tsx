/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IncomingReviewCard } from "./IncomingReviewCard";

const state = vi.hoisted(() => ({ allowed: true, from: vi.fn(), statuses: vi.fn(), lt: vi.fn() }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({permission, children}: any) => state.allowed && permission === "quality.view" ? children : null,
}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{from:state.from}}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({to,search,children}: any) => <a href={to+"?queue="+search.queue}>{children}</a>,
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); state.allowed = true; });
function mount() {
  state.from.mockReturnValue({select:()=>({in:state.statuses})});
  state.statuses.mockReturnValue({lt:state.lt});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><IncomingReviewCard actorId="lead" /></QueryClientProvider>);
}
it("does not query or show inspection data without quality access", () => {
  state.allowed = false;
  mount();
  expect(state.from).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it("links pending and held counts to the overdue selection", async () => {
  state.lt.mockResolvedValue({count:5,error:null});
  mount();
  await screen.findByText("5");
  expect(state.from).toHaveBeenCalledWith("incoming_inspections");
  expect(state.statuses).toHaveBeenCalledWith("status",["PENDING","HOLD"]);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/quality/incoming?queue=overdue");
});
it("distinguishes a failed count from a verified empty queue", async () => {
  state.lt.mockResolvedValueOnce({count:null,error:{}}).mockResolvedValueOnce({count:0,error:null});
  mount();
  await screen.findByText("Unavailable");
  fireEvent.click(screen.getByText("Retry count"));
  await screen.findByText("0");
});
