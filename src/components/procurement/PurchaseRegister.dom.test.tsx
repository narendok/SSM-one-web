/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { PurchaseRequestsPage } from "@/routes/_authenticated/procurement.requests";

const state = vi.hoisted(() => ({ edit: false, range: vi.fn(), review: vi.fn() }));
vi.mock("@/components/procurement/AssignedBomReviews", () => ({ AssignedBomReviews: () => null }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({
    children,
    fallback,
  }: {
    children: React.ReactNode;
    fallback?: React.ReactNode;
  }) => (state.edit ? children : (fallback ?? null)),
}));
vi.mock("@/lib/phase6.functions", () => ({
  createPurchaseRequest: vi.fn(),
  reviewPhase6Record: state.review,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "first" } }) }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search?: Record<string, string>;
    children: React.ReactNode;
  }) => <a href={to + "?" + new URLSearchParams(search)}>{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order() {
          return this;
        },
        range: state.range,
      }),
    }),
  },
}));
afterEach(() => {
  cleanup();
  state.edit = false;
  vi.resetAllMocks();
});
const row = (id: string) => ({
  id,
  request_number: "PR-" + id,
  source_type: "MANUAL",
  created_at: "2026-08-01",
  status: "SUBMITTED",
  urgency: "NORMAL",
  items: [{ count: 17 }],
});
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (actorId: string) => (
    <QueryClientProvider client={client}>
      <PurchaseRequestsPage actorId={actorId} />
    </QueryClientProvider>
  );
  const { rerender } = render(view("first"));
  return { client, switchActor: () => rerender(view("second")) };
}
it("reads all pages, links the precise request and isolates the next user", async () => {
  state.range
    .mockResolvedValueOnce({ data: [row("a")], count: 2 })
    .mockResolvedValueOnce({ data: [row("b")], count: 2 })
    .mockResolvedValueOnce({ data: [], count: 0 });
  const { switchActor } = setup();
  const link = await screen.findByRole("link", { name: "PR-b" });
  expect(link.getAttribute("href")).toBe("/procurement/requests?request=b");
  expect(within(link.closest("tr")!).getByText("17")).toBeTruthy();
  expect(state.range).toHaveBeenNthCalledWith(2, 1, 250);
  expect(screen.queryByText("Approve")).toBeNull();
  switchActor();
  expect(screen.queryByText("PR-a")).toBeNull();
  await screen.findByText("No purchase requests yet");
});
it("withholds partial totals until retry and refreshes approved RFQ options after review", async () => {
  state.edit = true;
  state.range
    .mockResolvedValueOnce({ data: [row("a")], count: 2 })
    .mockResolvedValueOnce({ data: [], count: 2 })
    .mockResolvedValue({ data: [row("a")], count: 1 });
  state.review.mockResolvedValue({});
  const { client } = setup();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  await screen.findByRole("alert");
  expect(screen.queryByText("Active requests")).toBeNull();
  expect(screen.queryByText("PR-a")).toBeNull();
  fireEvent.click(screen.getByText("Retry"));
  fireEvent.click(await screen.findByText("Approve"));
  await vi.waitFor(() =>
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["approved_purchase_requests"] }),
  );
  expect(state.review).toHaveBeenCalledWith({
    data: { recordType: "purchase_request", recordId: "a", decision: "APPROVED" },
  });
});

it("offers RFQ handoff only on approved rows", async () => {
  state.edit = true;
  state.range.mockResolvedValue({
    data: [row("a"), { ...row("b"), status: "APPROVED" }],
    count: 2,
  });
  setup();
  expect((await screen.findByRole("link", { name: "Create RFQ" })).getAttribute("href")).toBe(
    "/procurement/rfqs?request=b",
  );
});
