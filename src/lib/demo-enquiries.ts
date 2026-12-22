import type { SalesEnquiry } from "./sales";

let owner = "";
let drafts: SalesEnquiry[] = [];

export function resetDemoEnquiries() {
  owner = "";
  drafts = [];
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
