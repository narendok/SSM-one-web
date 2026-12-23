import { activeComplaintStates } from "./service-complaint";
import { demoProposals, demoEnquiries } from "./demo-enquiries";
import { getStoredTestSession } from "./demo-auth";
import { readSalesRegister } from "./sales-register";
import { supabase } from "@/integrations/supabase/client";
import type { Project } from "@/lib/projects";

const sb = supabase as any;

export interface SalesCustomer { id: string; customer_code: string; legal_name: string; display_name: string | null; customer_type: string; industry: string | null; primary_email: string | null; primary_phone: string | null; status: string; account_owner_user_id: string | null; is_sample?: boolean; created_at: string; }
export interface SalesContact { id: string; customer_id: string; full_name: string; job_title: string | null; email: string | null; phone: string | null; mobile: string | null; is_primary: boolean; is_active: boolean; customer?: Pick<SalesCustomer, "id" | "legal_name" | "customer_code"> | null; }
export interface SalesEnquiry { id: string; contact_id?: string | null; enquiry_number: string; requirement_summary: string; source: string; enquiry_date: string; priority: string; status: string; application: string | null; product_type: string | null; estimated_volume: string | null; expected_timeline: string | null; next_action: string | null; next_action_date: string | null; notes: string | null; created_at: string; updated_at: string; customer?: Pick<SalesCustomer, "id" | "legal_name" | "customer_code" | "is_sample"> | null; }
export interface SalesOpportunity { id: string; opportunity_number: string; enquiry_id: string | null; name: string; stage: string; status: string; priority: string; application: string | null; product_type: string | null; nda_required: boolean; estimated_volume: string | null; target_timeline: string | null; next_action: string | null; next_action_date: string | null; customer?: Pick<SalesCustomer, "id" | "legal_name" | "customer_code" | "is_sample"> | null; primary_contact?: Pick<SalesContact, "id" | "full_name" | "email"> | null; }
export interface MasterSpecificationSummary { id: string; opportunity_id: string; customer_id: string; specification_number: string; title: string; status: string; current_version: number; }
export interface CustomerRequirement { id: string; requirement_number: string; opportunity_id: string; customer_id: string; title: string; status: string; current_revision: number; customer_reference: string | null; updated_at: string; opportunity?: Pick<SalesOpportunity, "id" | "name" | "opportunity_number"> | null; customer?: Pick<SalesCustomer, "id" | "legal_name" | "customer_code"> | null; }
export interface FeasibilityReview { id: string; requirement_id: string; department_id: string | null; reviewer_user_id: string | null; status: string; findings: string | null; assumptions: string | null; risks: string | null; reviewed_at: string | null; created_at: string; source_revision_id: string | null; source_revision_number: number | null; master_specification_version_id: string | null; master_specification_version_number: number | null; applicable_workstreams: unknown; requirement?: Pick<CustomerRequirement, "id" | "requirement_number" | "title" | "current_revision"> | null; department?: { id: string; name: string; code: string | null } | null; }
export interface CommercialRecord { id: string; requirement_id: string; quotation_reference: string | null; currency: string; quoted_amount: number | null; status: string; customer_authorized_at: string | null; authorization_reference: string | null; }
export interface RequirementBaseline { id: string; requirement_id: string; baseline_number: string; revision_number: number; status: string; approved_at: string; }
export interface PortalAccess { id: string; customer_id: string; contact_id: string | null; access_token: string; label: string; expires_at: string | null; is_active: boolean; customer?: Pick<SalesCustomer, "id" | "legal_name"> | null; contact?: Pick<SalesContact, "id" | "full_name" | "email"> | null; }
export interface SalesHandover { id: string; baseline_id: string; project_id: string | null; status: string; handover_notes: string | null; initiated_at: string | null; baseline?: Pick<RequirementBaseline, "id" | "baseline_number" | "requirement_id"> | null; }
export interface CustomerSupportTicket { id: string; complaint_code: string; title: string; severity: string; status: string; owner_user_id: string | null; customer_visible_update: string | null; updated_at: string; }

export type FeasibilityProvenanceState = { available: boolean; error: string | null };
type DeployedFeasibilityReview = Omit<FeasibilityReview, "source_revision_id" | "source_revision_number" | "master_specification_version_id" | "master_specification_version_number" | "applicable_workstreams">;
const CUSTOMER_SELECT = "id,customer_code,legal_name,display_name,customer_type,industry,primary_email,primary_phone,status,account_owner_user_id,is_sample,created_at";
const deployedProvenanceError = "Immutable feasibility provenance is unavailable in the deployed read model; readiness is blocked until the protected provenance contract is accepted.";

export function withUnavailableFeasibilityProvenance(reviews: DeployedFeasibilityReview[], error = deployedProvenanceError): { reviews: FeasibilityReview[]; provenance: FeasibilityProvenanceState } {
  return { reviews: reviews.map((review) => ({ ...review, source_revision_id: null, source_revision_number: null, master_specification_version_id: null, master_specification_version_number: null, applicable_workstreams: null })), provenance: { available: false, error } };
}

import {
  SAMPLE_OEM_CUSTOMERS,
  SAMPLE_CONTACTS,
  SAMPLE_ENQUIRIES,
  SAMPLE_OPPORTUNITIES,
  SAMPLE_REQUIREMENTS,
  SAMPLE_BASELINES,
  SAMPLE_COMMERCIAL_RECORDS,
  SAMPLE_FEASIBILITY_REVIEWS,
  SAMPLE_LIFECYCLE_PROJECTS,
} from "./sample-data-lifecycle";

function mergeById<T extends { id: string }>(dbItems: T[], fallbackItems: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of fallbackItems) map.set(item.id, item);
  for (const item of dbItems) map.set(item.id, item);
  return Array.from(map.values());
}

function fetchEnquiries() {
  return readSalesRegister<SalesEnquiry>((start, end) =>
    sb.from("sales_enquiries").select("id,enquiry_number,contact_id,requirement_summary,source,enquiry_date,priority,status,application,product_type,estimated_volume,expected_timeline,next_action,next_action_date,notes,created_at,updated_at,customer:customers(id,legal_name,customer_code,is_sample)", { count: "exact" }).neq("status", "archived").order("created_at", { ascending: false })
      .order("id").range(start, end),
  );
}

function fetchOpportunities() {
  return readSalesRegister<SalesOpportunity>((start, end) =>
    sb.from("sales_opportunities").select("id,opportunity_number,enquiry_id,name,stage,status,priority,application,product_type,nda_required,estimated_volume,target_timeline,next_action,next_action_date,customer:customers(id,legal_name,customer_code,is_sample),primary_contact:customer_contacts(id,full_name,email)", { count: "exact" }).neq("status", "archived").order("updated_at", { ascending: false })
      .order("id").range(start, end),
  );
}

async function fetchReviewRegister() {
  const fields = "id,requirement_id,department_id,reviewer_user_id,status,findings,assumptions,risks,reviewed_at,created_at,requirement:customer_requirements(id,requirement_number,title,current_revision),department:departments(id,name,code)";
  let legacy = false;
  return readSalesRegister<FeasibilityReview>(async (start, end) => {
    const page = (columns: string) => sb.from("requirement_feasibility_reviews")
      .select(columns, { count: "exact" }).order("created_at", { ascending: false })
      .order("id").range(start, end);
    if (legacy) return page(fields);
    const result = await page(fields + ",source_revision_id,source_revision_number,master_specification_version_id,master_specification_version_number");
    if (start === 0 && ["42703", "PGRST204"].includes(result.error?.code) &&
        /(source_revision|master_specification_version)_(id|number)/.test(result.error.message)) {
      legacy = true;
      return page(fields);
    }
    return result;
  });
}
export async function fetchSalesOverview(): Promise<{ customers: SalesCustomer[]; contacts: SalesContact[]; enquiries: SalesEnquiry[]; opportunities: SalesOpportunity[]; clientProjects: Project[] | null; handoverProjects?: Project[] | null; masterSpecifications: MasterSpecificationSummary[]; requirements: CustomerRequirement[]; enquiryReviews?: FeasibilityReview[]; feasibilityReviews: FeasibilityReview[]; feasibilityProvenance: FeasibilityProvenanceState; commercialRecords: CommercialRecord[]; baselines: RequirementBaseline[]; portalAccess: PortalAccess[]; handovers: SalesHandover[]; departments: Array<{ id: string; name: string; code: string | null }>; employees: Array<{ user_id: string; display_name: string | null; official_email: string | null }>; supportTickets: CustomerSupportTicket[] | null }> {
  const demo = getStoredTestSession();
  if (demo) {
    const feasibility = withUnavailableFeasibilityProvenance(
      structuredClone(SAMPLE_FEASIBILITY_REVIEWS) as DeployedFeasibilityReview[],
    );
    return {
      customers: structuredClone(SAMPLE_OEM_CUSTOMERS),
      contacts: structuredClone(SAMPLE_CONTACTS),
      enquiries: [...demoEnquiries(demo.user.id), ...structuredClone(SAMPLE_ENQUIRIES)],
      opportunities: [...demoProposals(demo.user.id), ...structuredClone(SAMPLE_OPPORTUNITIES)],
      clientProjects: structuredClone(SAMPLE_LIFECYCLE_PROJECTS),
      requirements: structuredClone(SAMPLE_REQUIREMENTS),
      commercialRecords: structuredClone(SAMPLE_COMMERCIAL_RECORDS),
      baselines: structuredClone(SAMPLE_BASELINES),
      feasibilityReviews: feasibility.reviews,
      feasibilityProvenance: feasibility.provenance,
      masterSpecifications: [], portalAccess: [], handovers: [],
      departments: [], employees: [], supportTickets: null,
    };
  }
  const [customers, contacts, enquiries, opportunities, clientProjects, masterSpecifications, requirements, feasibilityReviews, commercialRecords, baselines, portalAccess, handovers, departments, employees, supportTickets] = await Promise.all([
    readSalesRegister((start, end) =>
      sb.from("customers").select(CUSTOMER_SELECT, { count: "exact" }).neq("status", "archived").order("created_at", { ascending: false }).order("id").range(start, end),
    ),
    readSalesRegister((start, end) =>
      sb.from("customer_contacts").select("id,customer_id,full_name,job_title,email,phone,mobile,is_primary,is_active,customer:customers(id,legal_name,customer_code)", { count: "exact" }).eq("is_active", true).order("full_name").order("id").range(start, end),
    ),
    fetchEnquiries(),
    fetchOpportunities(),
    readSalesRegister<Project>((start, end) =>
      sb.from("projects").select("*", { count: "exact" }).eq("status", "active").eq("drive_project_class", "CLIENT")
        .is("archived_at", null).order("name").order("id").range(start, end),
    ).catch(() => null),
    readSalesRegister((start, end) =>
      sb.from("master_specifications").select("id,opportunity_id,customer_id,specification_number,title,status,current_version", { count: "exact" }).order("updated_at", { ascending: false })
        .order("id").range(start, end),
    ),
    readSalesRegister((start, end) =>
      sb.from("customer_requirements").select("id,requirement_number,opportunity_id,customer_id,title,status,current_revision,customer_reference,updated_at,opportunity:sales_opportunities(id,name,opportunity_number),customer:customers(id,legal_name,customer_code)", { count: "exact" }).neq("status", "archived").order("updated_at", { ascending: false })
        .order("id").range(start, end),
    ),
    fetchReviewRegister(),
    readSalesRegister((start, end) =>
      sb.from("sales_commercial_records").select("id,requirement_id,quotation_reference,currency,quoted_amount,status,customer_authorized_at,authorization_reference", { count: "exact" }).order("updated_at", { ascending: false })
        .order("id").range(start, end),
    ),
    readSalesRegister((start, end) =>
      sb.from("requirement_baselines").select("id,requirement_id,baseline_number,revision_number,status,approved_at", { count: "exact" }).order("approved_at", { ascending: false })
        .order("id").range(start, end),
    ),
    sb.from("customer_portal_access").select("id,customer_id,contact_id,access_token,label,expires_at,is_active,customer:customers(id,legal_name),contact:customer_contacts(id,full_name,email)").order("created_at", { ascending: false }),
    readSalesRegister((start, end) =>
      sb.from("sales_project_handovers").select("id,baseline_id,project_id,status,handover_notes,initiated_at,baseline:requirement_baselines(id,baseline_number,requirement_id)", { count: "exact" }).order("created_at", { ascending: false })
        .order("id").range(start, end),
    ),
    sb.from("departments").select("id,name,code").eq("is_active", true).order("sort_order").order("name"),
    sb.from("employees").select("user_id,display_name,official_email").not("user_id", "is", null).eq("employment_status", "ACTIVE").order("display_name"),
    readSalesRegister<CustomerSupportTicket>((start, end) =>
      sb.from("customer_complaints")
        .select("id,complaint_code,title,severity,status,owner_user_id,customer_visible_update,updated_at", { count: "exact" })
        .in("status", [...activeComplaintStates])
        .order("updated_at", { ascending: false }).order("id").range(start, end),
    ).catch(() => null),
  ]);

  const rawFeasibility = mergeById<FeasibilityReview>((feasibilityReviews.data ?? []) as FeasibilityReview[], SAMPLE_FEASIBILITY_REVIEWS);
  const feasibility = withUnavailableFeasibilityProvenance(rawFeasibility as DeployedFeasibilityReview[]);

  return {
    customers: mergeById<SalesCustomer>((customers.data ?? []) as SalesCustomer[], SAMPLE_OEM_CUSTOMERS),
    contacts: mergeById<SalesContact>((contacts.data ?? []) as SalesContact[], SAMPLE_CONTACTS),
    enquiries: mergeById<SalesEnquiry>((enquiries.data ?? []) as SalesEnquiry[], SAMPLE_ENQUIRIES),
    opportunities: mergeById<SalesOpportunity>((opportunities.data ?? []) as SalesOpportunity[], SAMPLE_OPPORTUNITIES),
    handoverProjects: clientProjects?.data ?? null,
    clientProjects: clientProjects ? mergeById<Project>(clientProjects.data, SAMPLE_LIFECYCLE_PROJECTS) : null,
    masterSpecifications: (masterSpecifications.data ?? []) as MasterSpecificationSummary[],
    requirements: mergeById<CustomerRequirement>((requirements.data ?? []) as CustomerRequirement[], SAMPLE_REQUIREMENTS),
    enquiryReviews: feasibility.reviews.map((row, index) => ({
      ...row, // Routing only, never approval evidence.
      source_revision_id: rawFeasibility[index].source_revision_id ?? null,
      source_revision_number: rawFeasibility[index].source_revision_number ?? null,
      master_specification_version_id: rawFeasibility[index].master_specification_version_id ?? null,
      master_specification_version_number: rawFeasibility[index].master_specification_version_number ?? null,
    })),
    feasibilityReviews: feasibility.reviews,
    feasibilityProvenance: feasibility.provenance,
    commercialRecords: mergeById<CommercialRecord>((commercialRecords.data ?? []) as CommercialRecord[], SAMPLE_COMMERCIAL_RECORDS),
    baselines: mergeById<RequirementBaseline>((baselines.data ?? []) as RequirementBaseline[], SAMPLE_BASELINES),
    portalAccess: (portalAccess.data ?? []) as PortalAccess[],
    handovers: (handovers.data ?? []) as SalesHandover[],
    departments: (departments.data ?? []) as Array<{ id: string; name: string; code: string | null }>,
    employees: (employees.data ?? []) as Array<{ user_id: string; display_name: string | null; official_email: string | null }>,
    supportTickets: supportTickets?.data ?? null,
  };
}