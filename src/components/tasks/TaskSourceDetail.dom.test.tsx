/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TaskSourceDetail } from "./TaskSourceDetail";

const mock = vi.hoisted(() => ({ actor: "first", read: vi.fn(), lines: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: mock.actor } }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: (key: string, id: string) => ({
          maybeSingle: () => mock.read(table, key, id),
          order: () => ({
            range: (start: number, end: number) => mock.lines(table, key, id, start, end),
          }),
        }),
      }),
    }),
  },
}));
afterEach(() => {
  cleanup();
  mock.actor = "first";
  vi.resetAllMocks();
});
function setup(kind: "request" | "capa") {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const view = () => (
    <QueryClientProvider client={client}>
      <TaskSourceDetail kind={kind} id="source" />
    </QueryClientProvider>
  );
  const { rerender } = render(view());
  return () => rerender(view());
}
it("shows every accessible material line from the linked request and clears on account switch", async () => {
  mock.read
    .mockResolvedValueOnce({
      data: { id: "source", request_number: "PR-44", required_date: "2026-12-01" },
    })
    .mockResolvedValueOnce({ data: null });
  mock.lines
    .mockResolvedValueOnce({
      count: 2,
      data: [{ id: "a", mpn: "ABC", required_quantity: 4, unit: "pcs" }],
    })
    .mockResolvedValueOnce({
      count: 2,
      data: [{ id: "b", description: "Cable", required_quantity: 3, unit: "m" }],
    });
  const refresh = setup("request");
  await screen.findByText("PR-44");
  expect(mock.read).toHaveBeenCalledWith("purchase_requests", "id", "source");
  expect(mock.lines).toHaveBeenLastCalledWith(
    "purchase_request_items",
    "purchase_request_id",
    "source",
    1,
    250,
  );
  for (const text of ["2026-12-01", "ABC", "4 pcs", "Cable", "3 m"])
    expect(screen.getByText(text)).toBeTruthy();
  mock.actor = "second";
  refresh();
  expect(screen.queryByText("PR-44")).toBeNull();
  await screen.findByText("The linked record is unavailable.");
  expect(mock.lines).toHaveBeenCalledTimes(2);
});
it("shows the linked CAPA evidence without loading purchasing data", async () => {
  mock.read.mockResolvedValue({
    data: {
      id: "source",
      capa_code: "CAPA-33",
      title: "Quality",
      problem_statement: "Fault",
      corrective_action: "Replace fixture",
      effectiveness_review: "Retested",
    },
  });
  setup("capa");
  await screen.findByText("CAPA-33 · Quality");
  expect(mock.read).toHaveBeenCalledWith("qms_capas", "id", "source");
  for (const text of ["Fault", "Replace fixture", "Retested"])
    expect(screen.getByText(text)).toBeTruthy();
  expect(mock.lines).not.toHaveBeenCalled();
});
it("withholds a different source even when returned by the query", async () => {
  mock.read.mockResolvedValue({ data: { id: "other", request_number: "PR-45" } });
  setup("request");
  await screen.findByText("The linked record is unavailable.");
  expect(screen.queryByText("PR-45")).toBeNull();
  expect(mock.lines).not.toHaveBeenCalled();
});
