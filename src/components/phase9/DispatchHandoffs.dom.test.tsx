/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DispatchHandoffs } from "./DispatchHandoffs";
const read = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "service" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select: () => ({ eq: () => ({ order: () => ({ order: () => ({ range: read }) }) }) }),
}) } }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children, to, search }: {
  children: import("react").ReactNode; to: string; search: Record<string,string>;
}) => <a href={to + "?" + new URLSearchParams(search)}>{children}</a> }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: ({ children }: { children: import("react").ReactNode }) => children }));
afterEach(() => { cleanup(); read.mockReset(); });
it("shows dispatched build snapshots and links to the matching complaint queue", async () => {
  read.mockResolvedValue({ count: 1, error: null, data: [{ id: "dispatch-1", dispatch_number: "D-1",
    customer_id: "customer", customer: { legal_name: "Acme", customer_code: "C1" }, dispatched_at: "2026-10-01",
    unit_count: [{count:1}], units: [{ production_unit_id: "u1", unit: { serial_number: "SN1" }, shipped_hw_revision: "B", shipped_fw_revision: "2" }] }] });
  render(<QueryClientProvider client={new QueryClient()}><DispatchHandoffs /></QueryClientProvider>);
  expect(await screen.findByText(/D-1/)).toBeTruthy();
  expect(screen.getByText(/SN1 · HW B · FW 2/)).toBeTruthy();
  expect(screen.getByText("Unit history").closest("a")?.getAttribute("href")).toContain("queue=all&shipment=dispatch-1&unit=u1");
  expect(screen.getByText("Report unit issue").closest("a")?.getAttribute("href")).toContain("dispatch=dispatch-1&unit=u1");
  expect(screen.getByRole("link", { name: "View complaints" }).getAttribute("href")).toContain("shipment=dispatch-1");
  expect(screen.getByRole("link", { name: "Register complaint" }).getAttribute("href")).toContain("dispatch=dispatch-1");
});

it("shows basic handoffs when snapshot columns are unavailable", async () => {
  read.mockResolvedValueOnce({ data: null, count: null, error: { code: "42703" } })
    .mockResolvedValueOnce({ count: 1, error: null, data: [{ id: "d2", dispatch_number: "D-2",
      customer_id: null, customer: null, unit_count: [{count:1}], units: [{ production_unit_id: "u2", unit: { serial_number: "SN2" } }] }] });
  render(<QueryClientProvider client={new QueryClient()}><DispatchHandoffs /></QueryClientProvider>);
  expect(await screen.findByText(/D-2/)).toBeTruthy();
  expect(screen.getByText(/SN2 · HW not recorded · FW not recorded/)).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
});

it("filters handoffs by shipped serial and restores the list when cleared", async () => {
  read.mockResolvedValue({ count: 2, error: null, data: [
    { id: "d1", dispatch_number: "D-1", customer: null, unit_count: [{count:1}], units: [{ production_unit_id: "u1", unit: { serial_number: "SN-100" } }] },
    { id: "d2", dispatch_number: "D-2", customer: null, unit_count: [{count:1}], units: [{ production_unit_id: "u2", unit: { serial_number: "SN-200" } }] },
  ] });
  render(<QueryClientProvider client={new QueryClient()}><DispatchHandoffs /></QueryClientProvider>);
  await screen.findByText(/D-1/);
  const search = screen.getByRole("searchbox", { name: "Search dispatch handoffs" });
  fireEvent.change(search, { target: { value: "sn-200" } });
  expect(screen.queryByText(/D-1/)).toBeNull();
  expect(screen.getByText(/D-2/)).toBeTruthy();
  fireEvent.change(search, { target: { value: "" } });
  expect(screen.getByText(/D-1/)).toBeTruthy();
});
