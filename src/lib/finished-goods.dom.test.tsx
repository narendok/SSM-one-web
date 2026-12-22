/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/production.release";

const mocks = vi.hoisted(() => ({ decide: vi.fn(), order: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select() { return this; }, in() { return this; }, order: mocks.order,
}) } }));
vi.mock("./production.functions", () => ({ decidePhase7FinishedGoodsRelease: mocks.decide }));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => children }));
afterEach(cleanup);
it("requires a fresh block reason and prevents re-release on hold", async () => {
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
