import type { masterSpecificationDraftSchema } from "./master-specification";
import type { SalesOpportunity, SalesEnquiry } from "./sales";

let owner = "";
let drafts: SalesEnquiry[] = [];

export function resetDemoEnquiries() {
  owner = "";
  drafts = [];
  proposals = [];
}

export function demoEnquiries(actor: string) {
  return owner === actor ? structuredClone(drafts) : [];
}

export function saveDemoEnquiry(actor: string, row: Omit<SalesEnquiry, "id" | "enquiry_number">) {
  if (!actor) throw new Error("Open a demo session first.");
  if (owner !== actor) resetDemoEnquiries();
  owner = actor;
  const id = "demo-enquiry-" + crypto.randomUUID();
  drafts.unshift({ ...structuredClone(row), id, enquiry_number: "DEMO-" + (drafts.length + 1) });
  return id;
}

type DemoProposal = SalesOpportunity & { specification: ReturnType<typeof masterSpecificationDraftSchema.parse> };
let proposals: DemoProposal[] = [];

export function demoProposals(actor: string) {
  return owner === actor ? structuredClone(proposals) : [];
}

export function saveDemoProposal(actor: string, row: Omit<DemoProposal, "id" | "opportunity_number">) {
  if (!actor) throw new Error("Open a demo session first.");
  if (owner !== actor) resetDemoEnquiries();
  owner = actor;
  const opportunity_number = "DEMO-P-" + (proposals.length + 1);
  const saved = { ...structuredClone(row), id: "demo-proposal-" + crypto.randomUUID(), opportunity_number };
  proposals.unshift(saved);
  return structuredClone(saved);
}

export function linkDemoCustomer(actor: string, id: string, customer: NonNullable<SalesEnquiry["customer"]>) {
  const row = drafts.find(item => item.id === id);
  if (!actor || owner !== actor || !row || row.customer || !customer.id) return false;
  row.customer = structuredClone(customer);
  return true;
}
