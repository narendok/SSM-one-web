/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/production.release";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), eol: vi.fn(), read: vi.fn(), decide: vi.fn(), order: vi.fn() }));
vi.mock("./production-eol", () => ({ latestEol: mocks.eol }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: () => ({
  select() { return this; }, in() { return this; }, order: mocks.order, eq() { return this; }, maybeSingle: mocks.read,
}) } }));
vi.mock("./production.functions", () => ({ decidePhase7FinishedGoodsRelease: mocks.decide }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => children }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
it("requires a fresh block reason and prevents re-release on hold", async () => {
  mocks.eol.mockRejectedValue(new Error("offline"));
  mocks.read.mockResolvedValue({ data: { id: "id", production_unit_id: "u", status: "BLOCKED", release_notes: "Failed retest" } });
  mocks.order.mockResolvedValue({ data: [{ id: "u", serial_number: "ABC", unit_status: "HOLD",
    release: { status: "RELEASED", release_notes: "Old approval" } }] });
  mocks.decide.mockResolvedValue("id");
  const Page = Route.options.component!;
  render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Update"));
  const block = screen.getByText("Block release") as HTMLButtonElement;
  expect(block.disabled).toBe(true);
  expect((screen.getByText("Save release details") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Reason for blocking release"), { target: { value: " Failed retest " } });
  fireEvent.click(block);
  await waitFor(() => expect(mocks.decide).toHaveBeenCalledWith({ data: {
    unitId: "u", status: "BLOCKED", packagingReference: null, notes: "Failed retest",
  } }));
});

it.each(["FAIL", "PASS"])("checks current %s evidence before releasing and verifies saved status", async result => {
  mocks.eol.mockResolvedValue({ result, tested_by: "operator", approved_by: "qa",
    tested_at: "2025-01-01", approved_at: "2025-01-02" });
  mocks.order.mockResolvedValue({ data: [{ id: "u", serial_number: "ABC", unit_status: "PASSED" }] });
  mocks.decide.mockResolvedValue("id");
  mocks.read.mockResolvedValueOnce({ data: { id: "id", production_unit_id: "u", status: "BLOCKED" } })
    .mockResolvedValue({ data: { id: "id", production_unit_id: "u", status: "RELEASED" } });
  const Page = Route.options.component!;
  render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Review release"));
  await screen.findByText(/Latest EOL/);
  const save = screen.getByText("Release unit") as HTMLButtonElement;
  expect(save.disabled).toBe(result === "FAIL");
  fireEvent.click(save);
  if (result === "FAIL") {
    expect(mocks.decide).not.toHaveBeenCalled();
    return;
  }
  await screen.findByText(/Saved decision could not be verified/);
  fireEvent.click(screen.getByText("Verify again"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.decide).toHaveBeenCalledTimes(1);
});

it.each([true, false, null])("checks missing evidence for route flag %s", async required => {
  mocks.eol.mockResolvedValue(null);
  mocks.rpc.mockResolvedValue({ data: required });
  mocks.order.mockResolvedValue({ data: [{ id: "u", serial_number: "ABC", unit_status: "PASSED" }] });
  const Page = Route.options.component!;
  render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Review release"));
  const save = screen.getByText("Release unit") as HTMLButtonElement;
  if (required) {
    await screen.findByText(/Required EOL test missing/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(save.disabled).toBe(true);
  } else {
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Approval evidence or release conditions"), { target: { value: "Approved route R2, visual check only" } });
    expect(save.disabled).toBe(false);
  }
});
