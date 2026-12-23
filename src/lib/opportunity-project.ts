import type { Project } from "./projects";
import type { RequirementBaseline, SalesHandover, SalesOpportunity, CustomerRequirement } from "./sales";

export function opportunityProject(
  opportunity: Pick<SalesOpportunity, "id" | "customer"> | null,
  requirements: Pick<CustomerRequirement, "id" | "customer_id" | "opportunity_id" | "requirement_number">[],
  baselines: RequirementBaseline[],
  handovers: SalesHandover[],
  projects: Pick<Project, "id" | "name" | "customer_id" | "opportunity_id" | "requirement_baseline_id">[] | null,
) {
  if (!opportunity?.id) return null;
  const linked = projects?.filter(row => row.opportunity_id === opportunity.id) ?? [];
  // The kickoff revision remains historical evidence when a requirement changes later.
  const ids = new Set(requirements.filter(row => row.opportunity_id === opportunity.id).map(row => row.id));
  const initiated = baselines.filter(row => ids.has(row.requirement_id) && row.status === "project_initiated");
  const transfers = handovers.filter(row => row.status === "completed" &&
    baselines.some(b => b.id === row.baseline_id && ids.has(b.requirement_id)));
  if (!linked.length && !initiated.length && !transfers.length) return null;
  if (linked.length !== 1 || initiated.length !== 1 || transfers.length !== 1) return "unverified";
  const [project] = linked;
  const [baseline] = initiated;
  const [transfer] = transfers;
  const requirement = requirements.find(row => row.id === baseline.requirement_id);
  if (!opportunity.customer?.id || !project.id || !requirement ||
      requirement.customer_id !== opportunity.customer.id || project.customer_id !== opportunity.customer.id ||
      project.requirement_baseline_id !== baseline.id || transfer.baseline_id !== baseline.id ||
      transfer.project_id !== project.id) return "unverified";
  return { project, baseline, requirement };
}

// A route parameter identifies a project to look up, never an authority to open Sales records.
export function projectSalesSource(projectId: string, sales: {
  opportunities: SalesOpportunity[];
  requirements: CustomerRequirement[];
  baselines: RequirementBaseline[];
  handovers: SalesHandover[];
  handoverProjects?: Project[] | null;
}) {
  const projects = sales.handoverProjects ?? [];
  const matches = projects.filter(project => project.id === projectId);
  if (matches.length !== 1) return null;
  const opportunities = sales.opportunities.filter(row => row.id === matches[0].opportunity_id);
  if (opportunities.length !== 1) return null;
  const kickoff = opportunityProject(opportunities[0], sales.requirements, sales.baselines, sales.handovers, projects);
  return kickoff && kickoff !== "unverified" && kickoff.project.id === projectId ? opportunities[0] : null;
}
