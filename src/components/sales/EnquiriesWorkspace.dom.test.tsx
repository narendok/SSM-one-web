/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reviewRevision } from "./review-revision";
import { EnquiriesWorkspace } from "./EnquiriesWorkspace";
import type { SalesOpportunity } from "@/lib/sales";
afterEach(cleanup);
const opportunity = {
  id: "opp",
  opportunity_number: "OPPORTUNITY-2026-0013",
  name: "Tracker connector variant",
  stage: "new",
  status: "active",
  enquiry_id: null,
  next_action: null,
  customer: { legal_name: "Sample customer", is_sample: true },
} as SalesOpportunity;
it("shows a compact status table and opens the exact row analysis or handover", async () => {
  const open = vi.fn(),
    analysis = vi.fn(),
    share = vi.fn();
  render(
    <EnquiriesWorkspace
      enquiries={[]}
      opportunities={[opportunity]}
      requirements={[]}
      reviews={[]}
      onNew={vi.fn()}
      onOpenEnquiry={vi.fn()}
      onOpenOpportunity={open}
      onOpenAnalysis={analysis}
      onShareOpportunity={share}
    />,
  );
  expect(screen.getByRole("table", { name: "Enquiries and opportunities" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Next action" })).toBeTruthy();
  expect(screen.getByText("active")).toBeTruthy();
  expect(screen.getByText("Prepare team handover")).toBeTruthy();
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Open shared analysis for OPPORTUNITY-2026-0013" }),
  );
  expect(analysis).toHaveBeenCalledWith(opportunity);
  await user.click(
    screen.getByRole("button", { name: "Prepare team handover for OPPORTUNITY-2026-0013" }),
  );
  expect(share).toHaveBeenCalledWith(opportunity);
  expect(open).not.toHaveBeenCalled();
  await user.type(screen.getByRole("textbox", { name: "Search sales pipeline" }), "unmatched");
  expect(screen.getByText(/No authorised enquiries/)).toBeTruthy();
});

it.each([
  [null, "feasible", "Verify review revisions", "1 revision unverified"],
  [1, "not_feasible", "Check current revision routing", "1 other revision"],
  [2, "not_feasible", "Review negative verdict", "0 pending · 1 completed"],
  [2, "feasible_with_conditions", "Check condition resolution", "0 pending · 1 completed"],
  [2, "pending", "Await assigned review", "1 pending · 0 completed"],
  [2, "feasible", "Check current revision routing", "1 other revision", 1],
  [2, "feasible", "Verify review revisions", "1 revision unverified", null],
] as const)(
  "reports revision %s verdict %s without treating historical reviews as current",
  (revision, status, action, counts, master: number | null = 2) => {
    render(
      <EnquiriesWorkspace
        enquiries={[]}
        opportunities={[opportunity]}
        specifications={[{opportunity_id:"opp", current_version:2} as import("@/lib/sales").MasterSpecificationSummary]}
        requirements={[
          {
            id: "req",
            opportunity_id: "opp",
            current_revision: 2,
          } as import("@/lib/sales").CustomerRequirement,
        ]}
        reviews={[
          {
            requirement_id: "req",
            department_id: "hardware",
            status,
            source_revision_number: revision,
            master_specification_version_number: master, master_specification_version_id:master ? "v"+master : null,
            source_revision_id: revision ? String(revision) : null,
          } as import("@/lib/sales").FeasibilityReview,
        ]}
        onNew={vi.fn()}
        onOpenEnquiry={vi.fn()}
        onOpenOpportunity={vi.fn()}
        onOpenAnalysis={vi.fn()}
        onShareOpportunity={vi.fn()}
      />,
    );
    expect(screen.getByText(action)).toBeTruthy();
    expect(screen.getByText(counts)).toBeTruthy();
  },
);

it("requires the exact version when opening the detailed analysis", () => {
  const row = {source_revision_id:"r2", source_revision_number:2,
    master_specification_version_id:"approved-v2", master_specification_version_number:2,
  } as import("@/lib/sales").FeasibilityReview;
  expect(reviewRevision(row,2,{number:2,id:"unrelated-v2"})).toBe("unverified");
  expect(reviewRevision(row,2,{number:2,id:"approved-v2"})).toBe("current");
});
