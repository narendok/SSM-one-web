/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/production.shopfloor";
import { requireUnitResult } from "./shop-floor";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("./production.functions", () => ({ recordPhase7UnitExecution: mocks.execute,
  recordPhase7UnitTest: vi.fn(), recordPhase7UnitInspection: vi.fn() }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function mount() {
  const step = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { id: "step", name: "Assembly", step_number: 3 } }) };
  mocks.from.mockImplementation((table: string) => table === "production_units" ?
    { select: () => ({ order: async () => ({ data: [{ id: "unit", work_order_id: "wo", current_step_id: "step",
      serial_number: "A1", unit_status: "IN_PROCESS", work_order: { route_id: "route", product_name: "Widget" } }] }) }) } : step);
  const Page = Route.options.component!;
  render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
  return step;
}

it.each(["Inspect", "Test"])("requires an explicit result for %s", async action => {
  mount();
  fireEvent.click(await screen.findByText(action));
  if (action === "Inspect") await screen.findByText(/Step 3/);
  expect((screen.getByText("Save record") as HTMLButtonElement).disabled).toBe(true);
  expect(() => requireUnitResult(action === "Inspect" ? "inspection" : "test", "STARTED")).toThrow();
});

it("retains notes when blocked and clears them when changing modes", async () => {
  const step = mount();
  mocks.execute.mockRejectedValueOnce(new Error("ALERT_HR_01"));
  fireEvent.click(await screen.findByText("Execute"));
  await screen.findByText(/Step 3/);
  expect(step.eq).toHaveBeenCalledWith("is_active", true);
  expect(step.eq).toHaveBeenCalledWith("id", "step");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Assembly notes" } });
  fireEvent.click(screen.getByText("Save record"));
  await screen.findByText(/shift ESD check-in/);
  expect(screen.getByDisplayValue("Assembly notes")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(await screen.findByText("Inspect"));
  await screen.findByText(/Step 3/);
  expect(screen.queryByDisplayValue("Assembly notes")).toBeNull();
});
