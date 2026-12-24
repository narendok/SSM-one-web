import { validPolicyFile } from "./hr-policy-file";
import { readRegisterPages } from "./register-pages";
import { checklistNeedsReview } from "./hr-checklist";
import { readInventoryPages } from "./assignment-pages";
import { supabase } from "@/integrations/supabase/client";

const sb = supabase as any;

export interface HrJobPosting { id: string; requisition_id?: string | null; department_id?: string | null; job_code: string | null; slug: string; title: string; summary: string | null; description: string; location: string | null; employment_type: string; work_mode: string; is_published: boolean; published_at: string | null; created_at: string; department?: { id: string; name: string | null; code: string | null } | null; }
export interface HrJobRequisition { id: string; created_by: string | null; hiring_manager_user_id: string | null; department_id: string | null; requisition_code: string | null; title: string; job_profile_id: string | null; employment_type: string; work_mode: string; location: string | null; headcount: number; status: string; target_start_date: string | null; created_at: string; department?: { id: string; name: string | null; code: string | null } | null; job_profile?: { id: string; name: string } | null; }
export interface HrJobProfile { id: string; name: string; designation: string | null; department_id: string | null; summary: string | null; is_active: boolean; department?: { id: string; name: string; code: string | null } | null; }
export interface HrLeaveRequest { id: string; start_date: string; end_date: string; total_days: number; reason: string | null; status: string; approver_note: string | null; created_at: string; leave_type?: { id: string; name: string; code: string } | null; }
export interface HrLeaveType { id: string; name: string; code: string; annual_quota: number; requires_approval: boolean; }
export interface HrTrainingEnrollment { id: string; status: string; due_date: string | null; completed_at: string | null; score: number | null; program?: { id: string; title: string; delivery_mode: string; is_mandatory: boolean } | null; }
export interface HrCandidate { college?: string | null; domain?: string | null; id: string; full_name: string; email: string; phone: string | null; current_location: string | null; resume_filename: string | null; resume_storage_path: string | null; }
export interface HrApplication { id: string; stage: string; status: string; submitted_at: string; cover_letter: string | null; candidate: HrCandidate | null; posting: (Pick<HrJobPosting, "id" | "title" | "slug"> & Partial<Pick<HrJobPosting, "department_id" | "department">>) | null; }
export interface HrInterviewRound { id: string; application_id: string; title: string; interviewer_user_id: string; scheduled_for: string | null; meeting_notes: string | null; status: string; }
export interface HrOffer { updated_at: string; id: string; application_id: string; status: string; compensation: { annual_compensation?: number; currency?: string }; notes: string | null; sent_at: string | null; }
export interface HrTrainingProgram { id: string; title: string; description: string | null; delivery_mode: string; is_mandatory: boolean; is_active: boolean; department_id?: string | null; department?: { id: string; name: string } | null; }
export interface HrPolicy { id: string; policy_code: string; title: string; summary: string | null; version: string; is_active: boolean; published_at: string | null; }
export interface HrOnboardingPlan { id: string; name: string; description: string | null; is_active: boolean; department_id?: string | null; department?: { id: string; name: string } | null; items?: HrOnboardingItem[]; }
export interface HrOnboardingItem { id: string; title: string; description: string | null; owner_kind: string; due_offset_days: number; is_required: boolean; sort_order: number; }
export interface HrEmployeeOnboardingItem { id: string; title: string; description: string | null; owner_kind: string; owner_user_id?: string | null; due_date: string | null; is_required: boolean; status: string; sort_order: number; }
export interface HrEmployeeOnboarding { id: string; status: string; welcome_kit_status: string; welcome_kit_notes: string | null; checklistIncomplete: boolean; employee: { id: string; display_name: string | null; official_email: string | null; employee_code: string | null } | null; plan: { id: string; name: string } | null; items: HrEmployeeOnboardingItem[]; }

const POSTING_SELECT = "id,job_code,slug,title,summary,description,location,employment_type,work_mode,is_published,published_at,created_at,department:departments(id,name,code)";

export async function fetchPublishedJobs(): Promise<HrJobPosting[]> { const { data, error } = await sb.from("hr_job_postings").select(POSTING_SELECT).eq("is_published", true).order("published_at", { ascending: false }); if (error) throw error; return (data ?? []) as HrJobPosting[]; }
export async function fetchPublishedJobBySlug(slug: string): Promise<HrJobPosting | null> { const { data, error } = await sb.from("hr_job_postings").select(POSTING_SELECT).eq("slug", slug).eq("is_published", true).maybeSingle(); if (error) throw error; return (data ?? null) as HrJobPosting | null; }

async function recruitmentRows(page: (start: number, end: number) => PromiseLike<{
  data: { id: string }[] | null; count: number | null; error: unknown;
}>) {
  return readInventoryPages(async (start, end) => {
    const result = await page(start, end);
    if (result.error) throw result.error;
    return result;
  });
}

export async function fetchRecruitmentSnapshot(): Promise<{ requisitions: HrJobRequisition[]; postings: HrJobPosting[]; applications: HrApplication[]; interviews: HrInterviewRound[]; offers: HrOffer[]; employees: Array<{ id: string; user_id: string | null; display_name: string | null; official_email: string | null }> }> {
  const [reqs, posts, applications, interviews, offers, employees] = await Promise.all([
    recruitmentRows((start, end) => sb.from("hr_job_requisitions").select("id,created_by,hiring_manager_user_id,department_id,requisition_code,title,job_profile_id,employment_type,work_mode,location,headcount,status,target_start_date,created_at,department:departments(id,name,code),job_profile:hr_job_profiles(id,name)", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(start, end)),
    recruitmentRows((start, end) => sb.from("hr_job_postings").select(POSTING_SELECT + ",requisition_id,department_id", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(start, end)),
    recruitmentRows((start, end) => sb.from("hr_applications").select("id,stage,status,submitted_at,cover_letter,candidate:hr_candidates(id,full_name,email,phone,current_location,resume_filename,resume_storage_path,college:confirmed_profile->>college,domain:confirmed_profile->>domain),posting:hr_job_postings(id,title,slug,department_id,department:departments(id,name,code))", { count: "exact" }).order("submitted_at", { ascending: false }).order("id").range(start, end)),
    recruitmentRows((start, end) => sb.from("hr_interview_rounds").select("id,application_id,title,interviewer_user_id,scheduled_for,meeting_notes,status", { count: "exact" }).order("scheduled_for", { ascending: true }).order("id").range(start, end)),
    recruitmentRows((start, end) => sb.from("hr_offers").select("id,application_id,status,compensation,notes,sent_at,updated_at", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(start, end)),
    recruitmentRows((start, end) => sb.from("employees").select("id,user_id,display_name,official_email", { count: "exact" }).eq("employment_status", "ACTIVE").order("display_name").order("id").range(start, end)),
  ]);
  return { requisitions: reqs as HrJobRequisition[], postings: posts as HrJobPosting[], applications: applications as HrApplication[], interviews: interviews as HrInterviewRound[], offers: offers as HrOffer[], employees: employees as Array<{ id: string; user_id: string | null; display_name: string | null; official_email: string | null }> };
}

export async function fetchJobProfiles(): Promise<HrJobProfile[]> { const { data, error } = await sb.from("hr_job_profiles").select("id,name,designation,department_id,summary,is_active,department:departments(id,name,code)").eq("is_active", true).order("name"); if (error) throw error; return (data ?? []) as HrJobProfile[]; }

export async function fetchHrDashboard() { const [{ count: activeJobs }, { count: openRequisitions }, { count: pendingLeave }, { count: trainingAssigned }] = await Promise.all([sb.from("hr_job_postings").select("id", { count: "exact", head: true }).eq("is_published", true), sb.from("hr_job_requisitions").select("id", { count: "exact", head: true }).in("status", ["approved", "open", "pending_approval"]), sb.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"), sb.from("hr_training_enrollments").select("id", { count: "exact", head: true }).in("status", ["assigned", "in_progress"])]); return { activeJobs: activeJobs ?? 0, openRequisitions: openRequisitions ?? 0, pendingLeave: pendingLeave ?? 0, trainingAssigned: trainingAssigned ?? 0 }; }
export async function fetchLeaveOverview() { const [{ data: employee }, { data: leaveTypes }, { data: leaveRequests }, { data: balances }] = await Promise.all([sb.from("employees").select("id, display_name, official_email, designation").maybeSingle(), sb.from("hr_leave_types").select("id,name,code,annual_quota,requires_approval").eq("is_active", true).order("name"), sb.from("hr_leave_requests").select("id,start_date,end_date,total_days,reason,status,approver_note,created_at,leave_type:hr_leave_types(id,name,code)").order("created_at", { ascending: false }), sb.from("hr_leave_balances").select("id,year,balance,consumed,leave_type:hr_leave_types(id,name,code)").order("year", { ascending: false })]); return { employee: employee ?? null, leaveTypes: (leaveTypes ?? []) as HrLeaveType[], leaveRequests: (leaveRequests ?? []) as (HrLeaveRequest & { leave_type: { id: string; name: string; code: string } | null })[], balances: (balances ?? []) as Array<{ id: string; year: number; balance: number; consumed: number; leave_type: { id: string; name: string; code: string } | null }> }; }
export async function fetchTrainingOverview(): Promise<HrTrainingEnrollment[]> { const { data, error } = await sb.from("hr_training_enrollments").select("id,status,due_date,completed_at,score,program:hr_training_programs(id,title,delivery_mode,is_mandatory)").order("due_date", { ascending: true }); if (error) throw error; return (data ?? []) as HrTrainingEnrollment[]; }
export async function fetchTrainingAdministration() { const [programs, employees, enrollments] = await Promise.all([sb.from("hr_training_programs").select("id,title,description,delivery_mode,is_mandatory,is_active,department:departments(id,name)").order("created_at", { ascending: false }), sb.from("employees").select("id,display_name,official_email,designation").eq("employment_status", "ACTIVE").order("display_name"), sb.from("hr_training_enrollments").select("id,status,due_date,completed_at,employee:employees(display_name,official_email),program:hr_training_programs(title)").order("created_at", { ascending: false })]); for (const result of [programs, employees, enrollments]) if (result.error) throw result.error; return { programs: (programs.data ?? []) as HrTrainingProgram[], employees: employees.data ?? [], enrollments: enrollments.data ?? [] }; }
export async function fetchPolicyOverview(actor: string) {
  if (!actor) throw new Error("Sign in to review policies.");
  const employee = await supabase.from("employees").select("id").eq("user_id", actor).maybeSingle();
  if (employee.error) throw employee.error;
  const employeeId = employee.data?.id;
  let revisionReady = true;
  const [policies, receipts] = await Promise.all([
    readRegisterPages("HR policies", (start,end) => supabase.from("hr_policies")
      .select("*", { count: "exact" })
      .order("published_at", {ascending:false}).order("id").range(start,end)),
    employeeId ? readRegisterPages<{id:string;policy_id:string;employee_id:string;policy_version:string|null}>("personal acknowledgements", async (start,end) => {
      const result = await sb.from("hr_policy_acknowledgements").select("id,policy_id,employee_id,policy_version", {count:"exact"})
        .eq("employee_id",employeeId).order("id").range(start,end);
      if (start === 0 && ["42703","PGRST204"].includes(result.error?.code) &&
          result.error.message?.includes("policy_version")) {
        revisionReady = false;
        return { data: [], count: 0, error: null };
      }
      return result;
    }) : {data:[]},
  ]);
  const files = new Map<string,number>();
  const ids = [...new Set(policies.data.flatMap(p => p.document_node_id ? [p.document_node_id] : []))];
  for(let i=0;i<ids.length;i+=100){
    const result = await supabase.from("drive_nodes")
      .select("id,current_version,node_type,is_locked,is_trashed,sha256_checksum").in("id",ids.slice(i,i+100));
    if(!result.error) for(const file of result.data) if(validPolicyFile(file)) files.set(file.id,file.current_version);
  }
  const versions = new Map(policies.data.map(row => [row.id, row.version]));
  const own = receipts.data.filter(row => row.employee_id === employeeId);
  return { revisionReady, policies: policies.data.map(p=>({...p, fileReady: !!p.document_node_id && "document_version" in p && typeof p.document_version === "number" && files.get(p.document_node_id)===p.document_version})), employeeId: employeeId ?? null,
    legacyPolicyIds: new Set(own.filter(row => !row.policy_version).map(row => row.policy_id)),
    acknowledgedPolicyIds: new Set(own.filter(row => row.policy_version && row.policy_version === versions.get(row.policy_id)).map(row => row.policy_id)) };
}
export async function fetchOnboardingOverview() {
  const { data } = await readRegisterPages("onboarding plans", (start, end) => {
    const query = sb.from("hr_onboarding_plans").select("id,name,description,is_active,department_id,department:departments(id,name),items:hr_onboarding_items(id,title,description,owner_kind,due_offset_days,is_required,sort_order)", { count: "exact" }).eq("is_active", true);
    return query.order("created_at", { ascending: false }).order("id").range(start, end);
  });
  return data.map((plan: any) => ({ ...plan, items: [...(plan.items ?? [])].sort((a, b) => a.sort_order - b.sort_order) })) as HrOnboardingPlan[]; }
export async function fetchEmployeeOnboardingOverview(onboardingId?: string): Promise<HrEmployeeOnboarding[]> {
  const { data } = await readRegisterPages("employee onboarding", (start, end) => {
    let query = sb.from("hr_employee_onboardings").select("*,employee:employees(id,display_name,official_email,employee_code),plan:hr_onboarding_plans(id,name,items:hr_onboarding_items(id)),items:hr_employee_onboarding_items(id,source_item_id,title,description,owner_kind,owner_user_id,due_date,is_required,status,sort_order)", { count: "exact" });
    if (onboardingId) query = query.eq("id", onboardingId);
    return query.order("created_at", { ascending: false }).order("id").range(start, end);
  });
  return data.map((onboarding: any) => ({ ...onboarding, checklistIncomplete: checklistNeedsReview(onboarding.plan?.items ?? [], onboarding.items, onboarding.provisioning_reviews), items: [...(onboarding.items ?? [])].sort((a, b) => a.sort_order - b.sort_order) })) as HrEmployeeOnboarding[]; }
export function fetchSkillBaselines() {
  return readInventoryPages<{
    id: string;
    recorded_at: string;
    employee: { display_name: string | null; employee_code: string | null } | null;
  }>(async (from, to) => {
    const result = await sb.from("hr_skill_baselines")
      .select("id,recorded_at,employee:employees(display_name,employee_code)", { count: "exact" })
      .eq("status", "TRAINEE_SUPERVISED")
      .order("recorded_at", { ascending: false }).order("id").range(from, to);
    if (result.error) throw result.error;
    return result;
  });
}
