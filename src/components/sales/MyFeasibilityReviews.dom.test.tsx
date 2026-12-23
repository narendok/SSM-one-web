/** @vitest-environment jsdom */
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MyFeasibilityReviews } from "./MyFeasibilityReviews";

const read = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/my-feasibility-reviews.functions", () => ({
  listMyFeasibilityReviews: read, submitMyFeasibilityReview: vi.fn(), resolveMyFeasibilityConditions: vi.fn(),
}));

it("refreshes the exact assignment and retires its response form when a source changes", async () => {
  const client = new QueryClient();
  const row = { review_id: "r", source_revision_id: "a", master_specification_version_id: "b",
    source_revision_number: 2, specification_version_number: 4, status: "pending",
    source_current: true, requirement_summary:"Check power input", workstreams:["HARDWARE","TEST"], department_name: "HW", requirement_title: "Client title" };
  read.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([row])
    .mockResolvedValueOnce([{ ...row, source_current: false, findings: "private note" }]);
  try {
    render(<QueryClientProvider client={client}><MyFeasibilityReviews actorId="reviewer" /></QueryClientProvider>);
    fireEvent.click(await screen.findByText("Retry"));
    fireEvent.change(await screen.findByLabelText("Findings"), { target: { value: "draft" } });
    expect(screen.getByText("Check power input")).toBeTruthy();
    expect(screen.getByText("HARDWARE · TEST")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Verdict"), { target: { value: "feasible_with_conditions" } });
    const submit = screen.getByText("Record feasibility response") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Risks"), { target: { value: "Thermal limit" } });
    expect(submit.disabled).toBe(false);
    await client.invalidateQueries({ queryKey: ["my-feasibility-reviews", "reviewer"] });
    expect(await screen.findByText(/Earlier assignment/)).toBeTruthy();
    expect(screen.getByText(/Requirement revision 2.*Master Specification revision 4/)).toBeTruthy();
    expect(screen.queryByText(/Client title|Check power input|HARDWARE|private note|Record feasibility response/)).toBeNull();
    expect(screen.queryByLabelText("Findings")).toBeNull();
  } finally { cleanup(); }
});
