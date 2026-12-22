// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route } from "../routes/_authenticated/assignments";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), range: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mock.rpc, from: () => {
    const builder = { select: () => builder, order: () => builder, range: mock.range };
    return builder;
  } },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const rows = ["Relay", "Driver", "Switch"].map((name, i) => ({
  id: crypto.randomUUID(), component: { name }, quantity: 4, quantity_returned: i,
  status: i ? "partial" : "assigned", batch_id: "group", assigned_at: "2026-01-01",
}));
afterEach(() => { cleanup(); sessionStorage.clear(); vi.resetAllMocks(); });

async function openReview() {
  mock.range.mockResolvedValue({ data: rows, count: rows.length });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Page = Route.options.component!;
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Return all"));
  expect(await screen.findByText("Driver · 3 pcs")).toBeTruthy();
  expect(mock.rpc).not.toHaveBeenCalled();
  return client;
}

it("prevents posting when the reviewed bundle changes", async () => {
  const client = await openReview();
  act(() => { client.setQueryData(["assignments_all", "staff1"], rows.slice(1)); });
  await screen.findByText(/Bundle changed/);
  fireEvent.click(screen.getByText("Confirm bundle return"));
  expect(mock.rpc).not.toHaveBeenCalled();
});

it("stops on lost receipt and retries only the same outstanding request", async () => {
  await openReview();
  mock.rpc.mockResolvedValueOnce({ data: { assignment_id: rows[0].id, return_number: "R1" } })
    .mockRejectedValueOnce(new Error("disconnect"));
  fireEvent.click(screen.getByText("Confirm bundle return"));
  const retry = await screen.findByText("Retry original return");
  expect(mock.rpc).toHaveBeenCalledTimes(2);
  expect(mock.rpc.mock.calls[1][1]).toMatchObject({ _assignment_id: rows[1].id, _quantity: 3 });
  mock.rpc.mockResolvedValueOnce({ data: { assignment_id: rows[1].id, return_number: "R2" } });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByText("Retry original return")).toBeNull());
  expect(mock.rpc).toHaveBeenCalledTimes(3);
  expect(mock.rpc.mock.calls[2]).toEqual(mock.rpc.mock.calls[1]);
});
