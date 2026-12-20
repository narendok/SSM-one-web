/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AssignedBomReviews } from "./AssignedBomReviews";

const { list, read } = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "reviewer" } }) }));
vi.mock("@/lib/project-bom-procurement-review", () => ({
  procurementReviewContractState: { deployed: true, submitDisabledReason: "" },
}));
vi.mock("@/lib/project-bom-procurement-review.functions", () => ({
  listAssignedProjectBomReviews: list,
  readProjectBomProcurementReview: read,
}));
vi.mock("./ProcurementReviewQueue", () => ({
  ProcurementReviewQueue: ({ review }: { review: { id: string } }) => <p>Opened {review.id}</p>,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("reads only the selected request returned by the assigned queue", async () => {
  list.mockResolvedValue([
    { request_id: "request-a", bom_number: "BOM-1", bom_revision: "A", status: "PENDING_PROCUREMENT_ANALYSIS" },
    { request_id: "request-b", bom_number: "BOM-1", bom_revision: "B", status: "PENDING_PROCUREMENT_ANALYSIS" },
  ]);
  read.mockResolvedValue({ id: "request-b" });
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><AssignedBomReviews /></QueryClientProvider>);
  await screen.findByRole("option", { name: /Rev B/ });
  expect(read).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("combobox", { name: "BOM review" }), { target: { value: "request-b" } });
  expect(await screen.findByText("Opened request-b")).toBeTruthy();
  expect(read).toHaveBeenCalledExactlyOnceWith({ data: { requestId: "request-b" } });
});

it("retries a failed queue read without opening a review", async () => {
  list.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce([]);
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><AssignedBomReviews /></QueryClientProvider>);
  expect((await screen.findByRole("alert")).textContent).toContain("Assigned reviews could not be loaded");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByText("No BOM reviews are assigned to your projects.")).toBeTruthy());
  expect(read).not.toHaveBeenCalled();
});
