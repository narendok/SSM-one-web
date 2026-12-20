/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProcurementReviewQueue } from "./ProcurementReviewQueue";
import type { ProcurementReviewRequest } from "@/lib/project-bom-procurement-review.functions";

const { decide, analyze } = vi.hoisted(() => ({ decide: vi.fn(), analyze: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-bom-procurement-review.functions", () => ({
  analyzeProjectBomProcurementReview: analyze, decideProjectBomProcurementReview: decide,
}));
vi.mock("@/lib/project-bom-procurement-review", async (original) => ({
  ...await original<typeof import("@/lib/project-bom-procurement-review")>(),
  procurementReviewContractState: { deployed: true, submitDisabledReason: "" },
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const review: ProcurementReviewRequest = {
  id: "request", projectId: "project", projectBomId: "bom", pinnedBomNumber: "BOM-1",
  pinnedBomRevision: "B", pinnedBomUpdatedAt: "2026-12-20T00:00:00Z",
  submittedAt: "2026-12-20T00:01:00Z", status: "PENDING_PROCUREMENT_ANALYSIS",
  lines: [{
    id: "line", lineNumber: 1, sourceKind: "NEW_PART", sourceBomItemId: null, componentId: null,
    mpn: "PART-1", manufacturer: null, description: "Controller", referenceDesignators: "U1",
    quantity: 2, manualNote: null, analysis: null,
  }],
};

it("sends the displayed BOM and analysis revisions when the reviewer allows selection", async () => {
  const client = new QueryClient();
  const onUpdated = vi.fn().mockResolvedValue(undefined);
  decide.mockResolvedValue({ request_id: "request" });
  const view = (data: ProcurementReviewRequest) => (
    <QueryClientProvider client={client}><ProcurementReviewQueue review={data} onUpdated={onUpdated} /></QueryClientProvider>
  );
  const { rerender } = render(view(review));
  fireEvent.change(screen.getByPlaceholderText("Required by the protected decision contract"), {
    target: { value: "Supplier evidence reviewed." },
  });
  const allow = screen.getByRole<HTMLButtonElement>("button", { name: /Allow for Hardware selection/i });
  expect(allow.disabled).toBe(true);
  rerender(view({
    ...review,
    lines: [{ ...review.lines[0], analysis: {
      id: "analysis", revision: 4, availabilityState: "AVAILABLE", costState: "AVAILABLE",
      sourcingState: "AVAILABLE", observedUnitCost: 0, currency: "INR", supplierName: "Supplier",
      leadTimeDays: 2, alternateComponentId: null, analysisNote: "Confirmed", analyzedAt: review.submittedAt,
    } }],
  }));
  expect(allow.disabled).toBe(false);
  fireEvent.click(allow);
  await waitFor(() => expect(onUpdated).toHaveBeenCalledOnce());
  expect(decide).toHaveBeenCalledExactlyOnceWith({ data: {
    requestId: "request", expectedBomRevision: "B", expectedBomUpdatedAt: review.pinnedBomUpdatedAt,
    reviewedAnalysisRevisions: [{ requestLineId: "line", analysisRevision: 4 }],
    decision: "ALLOW", decisionNote: "Supplier evidence reviewed.", requestKey: expect.any(String),
  } });
});

it("retries the same line analysis and refreshes the review after saving", async () => {
  const client = new QueryClient();
  const onUpdated = vi.fn().mockResolvedValue(undefined);
  analyze.mockRejectedValueOnce(new Error("Transport unavailable"))
    .mockResolvedValueOnce({ analysis_revision: 1 });
  render(
    <QueryClientProvider client={client}>
      <ProcurementReviewQueue review={review} onUpdated={onUpdated} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByPlaceholderText("Current source, constraint, or follow-up"), {
    target: { value: "Awaiting vendor confirmation." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Record analysis" }));
  await screen.findByText("Transport unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry same analysis" }));
  await waitFor(() => expect(onUpdated).toHaveBeenCalledOnce());
  expect(analyze).toHaveBeenCalledTimes(2);
  expect(analyze.mock.calls[1]).toEqual(analyze.mock.calls[0]);
  expect(analyze.mock.calls[0][0].data).toMatchObject({
    requestId: "request", requestLineId: "line", expectedAnalysisRevision: 0,
    analysis: { analysisNote: "Awaiting vendor confirmation." },
  });
});
