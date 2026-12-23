import { expect, it } from "vitest";
import { projectSalesSource } from "./opportunity-project";
import type { Project } from "./projects";
import type { SalesOpportunity } from "./sales";

const opportunity = { id: "op", customer: { id: "customer" } } as SalesOpportunity;
const project = { id: "project", opportunity_id: "op", customer_id: "customer", requirement_baseline_id: "baseline" } as Project;
const records = {
  opportunities: [opportunity],
  requirements: [{ id: "req", customer_id: "customer", opportunity_id: "op", requirement_number: "REQ-01",
    current_revision: 4, title: "Controller", status: "active", customer_reference: null, updated_at: "2026-10-01" }],
  baselines: [{ id: "baseline", baseline_number: "BL-01", requirement_id: "req",
    revision_number: 3, status: "project_initiated", approved_at: "2026-09-01" }],
  handovers: [{ id: "handover", baseline_id: "baseline", project_id: "project",
    status: "completed", initiated_at: "2026-09-01", handover_notes: null }],
  handoverProjects: [project],
};

it("opens the original Sales opportunity after a later requirement change", () => {
  expect(projectSalesSource("project", records)).toBe(opportunity);
  expect(projectSalesSource("different", records)).toBeNull();
});

it("does not open a guessed, ambiguous or incomplete Sales handover", () => {
  for (const changes of [
    { handoverProjects: null },
    { handoverProjects: [project, project] },
    { handoverProjects: [{ ...project, customer_id: "other" }] },
    { opportunities: [opportunity, opportunity] },
    { handovers: [] },
    { handovers: [{ ...records.handovers[0], status: "pending" }] },
    { handovers: [{ ...records.handovers[0], project_id: "other" }] },
    { baselines: [{ ...records.baselines[0], status: "active" }] },
    { requirements: [{ ...records.requirements[0], customer_id: "other" }] },
  ]) expect(projectSalesSource("project", { ...records, ...changes })).toBeNull();
});
