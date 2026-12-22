/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/production.shopfloor";
import { matchesUnitReceipt, unitReceipt, requireUnitResult } from "./shop-floor";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("./production.functions", () => ({ recordPhase7UnitExecution: mocks.execute,
  recordPhase7UnitTest: vi.fn(), recordPhase7UnitInspection: vi.fn() }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function mount(range?: (start: number) => Promise<unknown>) {
  const step = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { id: "step", name: "Assembly", step_number: 3 } }) };
  mocks.from.mockImplementation((table: string) => table === "production_units" ?
    { select: () => ({ order() { return this; }, range: range ?? (async () => ({ count: 1, data: [{ id: "unit", work_order_id: "wo", current_step_id: "step",
      serial_number: "A1", unit_status: "IN_PROCESS", work_order: { route_id: "route", product_name: "Widget" } }] })) }) } : step);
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

it("finds units beyond the first backend page and combines status and text", async () => {
  const range = vi.fn(async (start: number) => ({
    count: 2, data: [{ id: String(start), serial_number: start ? "Late-2" : "First-1",
      unit_status: start ? "HOLD" : "IN_PROCESS", work_order: { work_order_number: "W-" + start } }],
  }));
  mount(range);
  await screen.findByText("Late-2");
  expect(range.mock.calls.map(([start]) => start)).toEqual([0, 1]);
  fireEvent.change(screen.getByLabelText("Find production units"), { target: { value: "w-1" } });
  expect(screen.queryByText("First-1")).toBeNull();
  fireEvent.change(screen.getByLabelText("Unit status"), { target: { value: "IN_PROCESS" } });
  expect(screen.getByText("No matching units.")).toBeTruthy();
});

it("rejects an incomplete list and retries without showing false zero totals", async () => {
  const range = vi.fn().mockResolvedValueOnce({ count: 3, data: [] }).mockResolvedValue({ count: 0, data: [] });
  mount(range);
  await screen.findByRole("alert");
  expect(screen.queryByText("Active units")).toBeNull();
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("No serialized units are available yet.");
});

it("pages through 51 serials and resets the page on search", async () => {
  mount(async () => ({ count: 51, data: Array.from({ length: 51 }, (_, i) =>
    ({ id: String(i), serial_number: "Serial-" + i, unit_status: "HOLD" })) }));
  await screen.findByText("Serial-0");
  expect(screen.queryByText("Serial-50")).toBeNull();
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText("Serial-50")).toBeTruthy();
  fireEvent.click(screen.getByText("Previous"));
  expect(screen.getByText("Serial-0")).toBeTruthy();
  fireEvent.click(screen.getByText("Next"));
  fireEvent.change(screen.getByLabelText("Find production units"), { target: { value: "serial-0" } });
  expect(screen.getByText("Serial-0")).toBeTruthy();
  expect(screen.queryByText("Next")).toBeNull();
});

it("rechecks a mismatched saved execution without another write", async () => {
  const query = mount();
  const row = { id: "saved", production_unit_id: "unit", work_order_id: "wo",
    status: "STARTED", route_step_id: "step", notes: null };
  mocks.execute.mockResolvedValueOnce("saved");
  fireEvent.click(await screen.findByText("Execute"));
  await screen.findByText(/Step 3/);
  const read = vi.fn().mockResolvedValueOnce({ data: { ...row, work_order_id: "wrong" } })
    .mockResolvedValueOnce({ data: row });
  query.maybeSingle = read;
  fireEvent.click(screen.getByText("Save record"));
  await screen.findByText(/saved details could not be verified/);
  expect(screen.getByText(/Record ID · saved/)).toBeTruthy();
  fireEvent.click(screen.getByText("Verify again"));
  await screen.findByText("Execute");
  expect(mocks.execute).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
});

it.each(["inspection", "test"] as const)("checks %s evidence and unit identity", mode => {
  const receipt = unitReceipt(mode, { id: "r", workOrderId: "wo", unitId: "u", stepId: "s",
    result: "PASS", testType: " Functional ", notes: " measured " });
  const row = { id: "r", work_order_id: "wo", production_unit_id: "u", result: "PASS",
    ...(mode === "inspection" ? { findings: "measured", route_step_id: "s" } : { notes: "measured", test_type: "Functional" }) };
  expect(matchesUnitReceipt(receipt, row)).toBe(true);
  expect(matchesUnitReceipt(receipt, { ...row, production_unit_id: "other" })).toBe(false);
  expect(matchesUnitReceipt(receipt, { ...row, result: "FAIL" })).toBe(false);
  expect(matchesUnitReceipt(receipt, { ...row, findings: "", notes: "" })).toBe(false);
});
