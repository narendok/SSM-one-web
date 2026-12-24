import {validPolicyFile} from "./hr-policy-file";
import { checklistNeedsReview } from "./hr-checklist";
import { provisioningReview } from "./hr-provisioning";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const interviewSchema = z.object({
  applicationId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  interviewerUserId: z.string().uuid(),
  scheduledFor: z.string().datetime().nullable(),
  meetingNotes: z.string().trim().max(4000).nullable(),
});

const feedbackSchema = z.object({
  previous: z.object({ id: z.string().uuid(), submitted_at: z.string().datetime({offset:true}).nullable() }).nullable(),
  roundId: z.string().uuid(),
  rating: z.number().min(1).max(5).nullable(),
  recommendation: z.enum(["strong_yes", "yes", "mixed", "no"]).nullable(),
  strengths: z.string().trim().max(4000).nullable(),
  concerns: z.string().trim().max(4000).nullable(),
});

const offerSchema = z.object({
  previous: z.object({ id: z.string().uuid(), updated_at: z.string().datetime({offset:true}) }).nullable(),
  applicationId: z.string().uuid(),
  status: z.enum(["draft", "pending_approval", "approved", "sent", "accepted", "declined", "withdrawn"]),
  annualCompensation: z.number().nonnegative().nullable(),
  currency: z.string().trim().min(3).max(8),
  notes: z.string().trim().max(4000).nullable(),
});

const trainingProgramSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).nullable(),
  departmentId: z.string().uuid().nullable(),
  deliveryMode: z.enum(["self_paced", "instructor_led", "external", "on_the_job"]),
  isMandatory: z.boolean(),
});

const trainingEnrollmentSchema = z.object({
  programId: z.string().uuid(),
  employeeId: z.string().uuid(),
  dueDate: z.string().min(10).nullable(),
});

const policySchema = z.object({
  documentNodeId: z.string().uuid().nullish(),
  policyCode: z.string().trim().min(2).max(64).regex(/^[A-Z0-9-]+$/),
  title: z.string().trim().min(2).max(200),
  summary: z.string().trim().max(4000).nullable(),
  version: z.string().trim().min(1).max(32),
  isActive: z.boolean(),
});

const acknowledgePolicySchema = z.object({ version: z.string().min(1), policyId: z.string().uuid() });

const onboardingPlanSchema = z.object({
  name: z.string().trim().min(2).max(200),
  departmentId: z.string().uuid().nullable(),
  description: z.string().trim().max(4000).nullable(),
});

const onboardingItemSchema = z.object({
  planId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).nullable(),
  ownerKind: z.enum(["employee", "manager", "hr", "it"]),
  dueOffsetDays: z.number().int().min(0).max(365),
  isRequired: z.boolean(),
});

const launchOnboardingSchema = z.object({
  applicationId: z.string().uuid(),
  planId: z.string().uuid().nullable(),
  officialEmail: z.string().trim().email().max(254),
  designation: z.string().trim().max(160).nullable(),
  departmentId: z.string().uuid().nullable(),
  reportingManagerUserId: z.string().uuid().nullable(),
  startDate: z.string().date().nullable(),
  welcomeKitRequired: z.boolean(),
});

const onboardingItemStatusSchema = z.object({
  itemId: z.string().uuid(),
  status: z.enum(["pending", "in_progress", "completed", "skipped"]),
});

async function requirePermission(sb: any, userId: string, permission: string) {
  const { data, error } = await sb.rpc("has_permission", { _user_id: userId, _permission_key: permission });
  if (error || !data) throw new Error("You do not have permission to perform this action.");
}

async function requireRecruitment(sb: any, userId: string) {
  const { data, error } = await sb.rpc("can_manage_recruitment", { _uid: userId });
  if (error || !data) throw new Error("You do not have permission to manage recruitment.");
}

async function requireTraining(sb: any, userId: string) {
  const { data, error } = await sb.rpc("can_manage_training", { _uid: userId });
  if (error || !data) throw new Error("You do not have permission to manage learning and policies.");
}

async function requireOnboarding(sb: any, userId: string) {
  const { data, error } = await sb.rpc("can_manage_onboarding", { _uid: userId });
  if (error || !data) throw new Error("You do not have permission to manage onboarding.");
}

async function getEmployeeId(sb: any, userId: string) {
  const { data, error } = await sb.from("employees").select("id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) throw new Error("Your employee profile is not set up yet.");
  return data.id as string;
}

async function logActivity(sb: any, userId: string, entityType: string, entityId: string, action: string, summary: string, afterData?: Record<string, unknown>) {
  const { error } = await sb.from("activity_log").insert({
    actor_user_id: userId,
    module_key: "hr",
    entity_type: entityType,
    entity_id: entityId,
    action,
    summary,
    after_data: afterData ?? null,
  });
  if (error) throw new Error(error.message);
}

const leaveRequestSchema = z.object({ employeeId: z.string().uuid(), leaveTypeId: z.string().uuid(), startDate: z.string().min(10), endDate: z.string().min(10), totalDays: z.number().positive(), reason: z.string().max(2000).nullable() });
const requisitionSchema = z.object({ title: z.string().min(1).max(200), departmentId: z.string().uuid().nullable(), jobProfileId: z.string().uuid().nullable(), employmentType: z.string().min(1).max(80), workMode: z.string().min(1).max(80), location: z.string().max(160).nullable(), headcount: z.number().int().positive().max(100), justification: z.string().max(4000).nullable(), targetStartDate: z.string().nullable() });
const postingSchema = z.object({ requisitionId: z.string().uuid().nullable(), departmentId: z.string().uuid().nullable(), slug: z.string().min(2).max(120), title: z.string().min(1).max(200), summary: z.string().max(240).nullable(), description: z.string().min(1).max(12000), location: z.string().max(160).nullable(), employmentType: z.string().min(1).max(80), workMode: z.string().min(1).max(80), isPublished: z.boolean() });
const publicApplicationSchema = z.object({ postingSlug: z.string().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), fullName: z.string().trim().min(2).max(160), email: z.string().trim().email().max(254), phone: z.string().trim().max(40).nullable(), currentLocation: z.string().trim().max(160).nullable(), coverLetter: z.string().trim().max(4000).nullable(), resume: z.object({ filename: z.string().trim().min(1).max(180), mimeType: z.enum(["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]), storagePath: z.string().regex(/^public-applications\/[0-9a-f-]+\/[a-z0-9-]+\.(pdf|doc|docx)$/), fileSize: z.number().int().positive().max(10 * 1024 * 1024) }).nullable() });
const publicApplicationStatusSchema = z.object({ statusToken: z.string().uuid() });
const applicationPipelineSchema = z.object({ applicationId: z.string().uuid(), stage: z.enum(["applied", "screening", "assessment", "interview", "offer", "hired", "rejected", "withdrawn"]), status: z.enum(["active", "on_hold", "hired", "rejected", "withdrawn"]) });
const candidateResumeSchema = z.object({ candidateId: z.string().uuid() });

export const createLeaveRequest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => leaveRequestSchema.parse(data)).handler(async ({ data, context }) => {
  const sb = context.supabase as any; const employeeId = await getEmployeeId(sb, context.userId); if (employeeId !== data.employeeId) throw new Error("You can only submit leave for your own employee profile.");
  const { data: employee, error: employeeError } = await sb.from("employees").select("reporting_manager_user_id").eq("id", employeeId).maybeSingle(); if (employeeError) throw new Error(employeeError.message);
  const { data: request, error } = await sb.from("hr_leave_requests").insert({ employee_id: employeeId, leave_type_id: data.leaveTypeId, start_date: data.startDate, end_date: data.endDate, total_days: data.totalDays, reason: data.reason, status: "pending", approver_user_id: employee?.reporting_manager_user_id ?? null, created_by: context.userId }).select("id").single();
  if (error || !request) throw new Error(error?.message ?? "Could not submit leave request."); await logActivity(sb, context.userId, "leave_request", request.id, "created", "Submitted leave request");
  return { id: request.id };
});

export const createJobRequisition = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => requisitionSchema.parse(data)).handler(async ({ data, context }) => {
  const sb = context.supabase as any;
  await requirePermission(sb, context.userId, "recruitment.manage");
  let departmentId = data.departmentId;
  if (data.jobProfileId) {
    const { data: profile, error } = await sb.from("hr_job_profiles")
      .select("department_id").eq("id", data.jobProfileId).eq("is_active", true).maybeSingle();
    if (error || !profile) throw new Error("Select an accessible active job profile.");
    if (profile.department_id && departmentId && profile.department_id !== departmentId) {
      throw new Error("Select the job profile’s department or choose another profile.");
    }
    departmentId ??= profile.department_id;
  }
  const title = data.title.trim();
  const duplicateQuery = sb.from("hr_job_requisitions").select("id,requisition_code,title")
    .ilike("title", title).in("status", ["draft", "pending_approval", "approved", "open"]);
  const { data: duplicate, error: duplicateError } = await (departmentId
    ? duplicateQuery.eq("department_id", departmentId)
    : duplicateQuery.is("department_id", null)).limit(1).maybeSingle();
  if (duplicateError) throw new Error("Could not check existing openings.");
  if (duplicate) throw new Error(`Possible existing opening: ${duplicate.requisition_code ?? duplicate.title}. Open that record instead of creating another.`);
  const { data: requisition, error } = await sb.from("hr_job_requisitions").insert({
    title, department_id: departmentId, job_profile_id: data.jobProfileId,
    hiring_manager_user_id: context.userId, employment_type: data.employmentType,
    work_mode: data.workMode, location: data.location, headcount: data.headcount,
    justification: data.justification, target_start_date: data.targetStartDate,
    status: "draft", created_by: context.userId,
  }).select("id,requisition_code").single();
  if (error || !requisition) throw new Error(error?.message ?? "Could not save requisition.");
  await logActivity(sb, context.userId, "job_requisition", requisition.id, "created", `Created requisition: ${requisition.requisition_code ?? title}`);
  return { id: requisition.id, requisitionCode: requisition.requisition_code };
});

export const createJobPosting = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => postingSchema.parse(data)).handler(async ({ data, context }) => {
  const sb = context.supabase as any; await requirePermission(sb, context.userId, "recruitment.manage");
  if (data.isPublished && !data.requisitionId) throw new Error("Link an approved requisition before publishing.");
  if (data.requisitionId) {
    const { data: requisition, error: readError } = await sb.from("hr_job_requisitions")
      .select("department_id,status").eq("id", data.requisitionId).maybeSingle();
    if (readError || !requisition) throw new Error("The selected requisition could not be verified.");
    if (requisition.department_id !== data.departmentId) throw new Error("The posting and requisition must use the same department.");
    if (data.isPublished && !["approved", "open"].includes(requisition.status)) {
      throw new Error("Only an approved or open requisition can be published.");
    }
  }
  const { data: existing } = await sb.from("hr_job_postings").select("id,job_code,title").eq("slug", data.slug).maybeSingle(); if (existing) throw new Error(`This page link is already used by ${existing.job_code ?? existing.title}. Choose a different page link.`); const { data: posting, error } = await sb.from("hr_job_postings").insert({ requisition_id: data.requisitionId, department_id: data.departmentId, slug: data.slug, title: data.title, summary: data.summary, description: data.description, location: data.location, employment_type: data.employmentType, work_mode: data.workMode, is_published: data.isPublished, published_at: data.isPublished ? new Date().toISOString() : null, created_by: context.userId }).select("id,job_code").single(); if (error || !posting) throw new Error(error?.code === "23505" ? "This page link is already used by another opening." : error?.message ?? "Could not save job posting."); await logActivity(sb, context.userId, "job_posting", posting.id, "created", `Created job posting: ${posting.job_code ?? data.title}`); return { id: posting.id, jobCode: posting.job_code };
});

export const submitPublicJobApplication = createServerFn({ method: "POST" }).inputValidator((data) => publicApplicationSchema.parse(data)).handler(async ({ data }) => { const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server"); const { data: result, error } = await sb.rpc("submit_public_job_application", { _posting_slug: data.postingSlug, _full_name: data.fullName, _email: data.email, _phone: data.phone ?? "", _current_location: data.currentLocation ?? "", _cover_letter: data.coverLetter ?? "", _resume_filename: data.resume?.filename ?? null, _resume_mime_type: data.resume?.mimeType ?? null, _resume_storage_path: data.resume?.storagePath ?? null, _resume_file_size: data.resume?.fileSize ?? null }); if (error || !result) throw new Error(error?.message ?? "Could not submit your application."); const parsed = result as { status_token?: string }; if (!parsed.status_token) throw new Error("Your application was saved, but its reference could not be created."); return { statusToken: parsed.status_token }; });

export const getPublicApplicationStatus = createServerFn({ method: "GET" }).inputValidator((data) => publicApplicationStatusSchema.parse(data)).handler(async ({ data }) => { const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server"); const { data: result, error } = await sb.rpc("get_public_application_status", { _status_token: data.statusToken }); if (error) throw new Error("Could not check the application status."); const application = Array.isArray(result) ? result[0] : null; return application ? { roleTitle: application.role_title, stage: application.stage, status: application.status, submittedAt: application.submitted_at } : null; });

export const updateApplicationPipeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => applicationPipelineSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await requireRecruitment(sb, context.userId);
    const terminal = ["hired", "rejected", "withdrawn"];
    if (terminal.includes(data.stage) ? data.status !== data.stage : terminal.includes(data.status)) {
      throw new Error("Candidate stage and status must agree.");
    }

    const { data: current, error: readError } = await sb.from("hr_applications")
      .select("id,stage,status").eq("id", data.applicationId).maybeSingle();
    if (readError || !current) throw new Error("Could not load the current candidate stage.");
    if (current.stage === data.stage && current.status === data.status) return { id: current.id };
    if (terminal.includes(current.stage) || terminal.includes(current.status)) {
      throw new Error("A completed candidate decision cannot be changed from the pipeline.");
    }
    if (data.stage === "hired") {
      const { data: offer, error: offerError } = await sb.from("hr_offers")
        .select("id,status").eq("application_id", current.id).maybeSingle();
      if (offerError || offer?.status !== "accepted") {
        throw new Error("Record the candidate's accepted offer before marking them hired.");
      }
    }

    const { data: application, error } = await sb.from("hr_applications")
      .update({ stage: data.stage, status: data.status })
      .eq("id", current.id).eq("stage", current.stage).eq("status", current.status)
      .select("id,stage,status").maybeSingle();
    if (error || !application || application.stage !== data.stage || application.status !== data.status) {
      throw new Error("Candidate stage could not be confirmed. Refresh the pipeline before retrying.");
    }
    await logActivity(sb, context.userId, "job_application", application.id, "pipeline_updated",
      "Updated candidate stage", { stage: data.stage, status: data.status });
    return { id: application.id };
  });

export const getCandidateResumeUrl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => candidateResumeSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireRecruitment(sb, context.userId); const { data: candidate, error } = await sb.from("hr_candidates").select("resume_storage_path").eq("id", data.candidateId).maybeSingle(); if (error || !candidate?.resume_storage_path) throw new Error("No resume is available for this candidate."); const { supabaseAdmin } = await import("@/integrations/supabase/client.server"); const { data: signed, error: signedError } = await supabaseAdmin.storage.from("project-drive").createSignedUrl(candidate.resume_storage_path, 60); if (signedError || !signed?.signedUrl) throw new Error("Could not prepare the resume for viewing."); return { url: signed.signedUrl }; });

export const createInterviewRound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => interviewSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireRecruitment(sb, context.userId);
    const { data: round, error } = await sb.from("hr_interview_rounds").insert({
      application_id: data.applicationId,
      title: data.title,
      interviewer_user_id: data.interviewerUserId,
      scheduled_for: data.scheduledFor,
      meeting_notes: data.meetingNotes,
      created_by: context.userId,
    }).select("id").single();
    if (error || !round) throw new Error(error?.message ?? "Could not schedule the interview.");
    await logActivity(sb, context.userId, "interview_round", round.id, "scheduled", `Scheduled interview: ${data.title}`);
    return { id: round.id };
  });

export const submitInterviewFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => feedbackSchema.parse(data))
  .handler(async ({ data, context }) => {
    if (data.rating == null && !data.recommendation && !data.strengths?.trim() && !data.concerns?.trim())
      throw new Error("Enter a rating, recommendation or written feedback.");
    const sb = context.supabase as any;
    const { data: round, error: roundError } = await sb.from("hr_interview_rounds").select("id,interviewer_user_id,status").eq("id", data.roundId).maybeSingle();
    if (roundError || !round) throw new Error("Interview round not found.");
    const { data: recruitmentManager } = await sb.rpc("can_manage_recruitment", { _uid: context.userId });
    if (!recruitmentManager && round.interviewer_user_id !== context.userId) throw new Error("You can only submit feedback for your own interview.");
    if (["cancelled", "canceled"].includes(round.status.toLowerCase()))
      throw new Error("This interview was cancelled. Refresh the candidate journey.");
    const values = {
      round_id: data.roundId,
      interviewer_user_id: context.userId,
      rating: data.rating,
      recommendation: data.recommendation,
      strengths: data.strengths,
      concerns: data.concerns,
      submitted_at: new Date().toISOString(),
    };
    const table = sb.from("hr_interview_feedback");
    let write;
    if (data.previous) {
      const update = table.update(values).eq("id", data.previous.id)
        .eq("round_id", data.roundId).eq("interviewer_user_id", context.userId);
      write = data.previous.submitted_at === null ? update.is("submitted_at", null)
        : update.eq("submitted_at", data.previous.submitted_at);
    } else {
      write = table.insert(values);
    }
    const { data: feedback, error } = await write.select("id").maybeSingle();
    if (error?.code === "23505" || (!error && !feedback))
      throw new Error("Feedback changed or is unavailable. Reload your feedback before saving.");
    if (error || !feedback) throw new Error("Could not save interview feedback.");
    // The feedback has committed. Report each subsequent outcome without repeating the write.
    let completed = round.status === "completed";
    if (!completed) {
      try {
        const result = await sb.from("hr_interview_rounds").update({ status: "completed" })
          .eq("id", data.roundId).eq("status", round.status)
          .eq("interviewer_user_id", round.interviewer_user_id)
          .select("id,status").maybeSingle();
        completed = !result.error && result.data?.id === data.roundId && result.data?.status === "completed";
      } catch {
        completed = false;
      }
    }
    let auditConfirmed = false;
    try {
      await logActivity(sb, context.userId, "interview_feedback", feedback.id, "submitted",
        "Submitted interview feedback", { round_id: data.roundId, completion_confirmed: completed });
      auditConfirmed = true;
    } catch {
      // The caller must reconcile missing audit evidence separately.
    }
    return { id: feedback.id, completed, auditConfirmed };
  });

export const saveOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => offerSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireRecruitment(sb, context.userId);
    const { data: current, error: readError } = await sb.from("hr_offers")
      .select("id,status,compensation,approved_by,sent_at,created_by,updated_at")
      .eq("application_id", data.applicationId).maybeSingle();
    if (readError) throw new Error("Could not verify the existing offer.");
    if (current ? !data.previous || current.id !== data.previous.id || current.updated_at !== data.previous.updated_at : data.previous) {
      throw new Error("Offer changed. Reload the candidate and review the latest terms.");
    }
    const transitions: Record<string, string[]> = {
      draft: ["draft", "pending_approval"],
      pending_approval: ["draft", "pending_approval", "approved"],
      approved: ["sent", "withdrawn"],
      sent: ["accepted", "declined", "withdrawn"],
    };
    if (!current ? data.status !== "draft" : !transitions[current.status]?.includes(data.status)) {
      throw new Error("Save a draft, record approval and mark the offer sent before recording a candidate response.");
    }
    if (data.status === "approved" && (!current?.created_by || current.created_by === context.userId)) {
      throw new Error("A different authorized reviewer must approve this offer.");
    }
    if (data.status === "sent" && !current?.approved_by) throw new Error("An offer approval record is required before sending.");
    if (["accepted", "declined"].includes(data.status) && (!current?.sent_at || !current.approved_by)) {
      throw new Error("Verify the approval and sending record before recording the candidate response.");
    }

    const mutableTerms = !current || current.status === "draft";
    const proposedTerms = data.annualCompensation === null ? {} : {
      annual_compensation: data.annualCompensation, currency: data.currency,
    };
    const compensation = mutableTerms ? proposedTerms : current.compensation;
    const fields = {
      status: data.status,
      compensation,
      notes: data.notes,
      updated_at: new Date().toISOString(),
      approved_by: data.status === "approved" ? context.userId : current?.approved_by ?? null,
      sent_at: data.status === "sent" ? new Date().toISOString() : current?.sent_at ?? null,
    };
    const write = current
      ? sb.from("hr_offers").update(fields).eq("id", current.id).eq("status", current.status)
          .eq("application_id", data.applicationId).eq("updated_at", current.updated_at)
      : sb.from("hr_offers").insert({ ...fields, application_id: data.applicationId, created_by: context.userId });
    const { data: offer, error } = await write.select("id,status").maybeSingle();
    if (error || !offer || offer.status !== data.status) {
      throw new Error("Could not confirm the offer update. Refresh the candidate before retrying.");
    }
    try {
      await logActivity(sb, context.userId, "offer", offer.id, "saved", `Updated offer as ${data.status}`, { status: data.status });
    } catch {
      return { id: offer.id, auditConfirmed: false };
    }
    return { id: offer.id, auditConfirmed: true };
  });

export const createTrainingProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => trainingProgramSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireTraining(sb, context.userId);
    const { data: program, error } = await sb.from("hr_training_programs").insert({
      title: data.title, description: data.description, department_id: data.departmentId,
      delivery_mode: data.deliveryMode, is_mandatory: data.isMandatory, created_by: context.userId,
    }).select("id").single();
    if (error || !program) throw new Error(error?.message ?? "Could not create the learning program.");
    await logActivity(sb, context.userId, "training_program", program.id, "created", `Created learning program: ${data.title}`);
    return { id: program.id };
  });

export const assignTraining = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => trainingEnrollmentSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireTraining(sb, context.userId);
    const { data: enrollment, error } = await sb.from("hr_training_enrollments").upsert({
      employee_id: data.employeeId, program_id: data.programId, due_date: data.dueDate, status: "assigned",
    }, { onConflict: "employee_id,program_id" }).select("id").single();
    if (error || !enrollment) throw new Error(error?.message ?? "Could not assign the learning program.");
    await logActivity(sb, context.userId, "training_enrollment", enrollment.id, "assigned", "Assigned learning program");
    return { id: enrollment.id };
  });

async function checkPolicyFile(sb:any,id:string,version?:number|null){
  const {data,error}=await sb.from("drive_nodes").select("id,node_type,is_locked,is_trashed,current_version,sha256_checksum").eq("id",id).maybeSingle();
  if(error || !validPolicyFile(data,version)) throw new Error("The locked policy file is unavailable or changed. Contact HR.");
  return data.current_version as number;
}
export const createPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => policySchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireTraining(sb, context.userId);
    if(data.isActive && !data.documentNodeId && !data.summary?.trim()) throw new Error("Provide policy text or a locked Vault file.");
    const attachment = data.documentNodeId ? {document_node_id:data.documentNodeId,document_version:await checkPolicyFile(sb,data.documentNodeId)} : {};
    const { data: policy, error } = await sb.from("hr_policies").insert({
      ...attachment,
      policy_code: data.policyCode, title: data.title, summary: data.summary, version: data.version,
      is_active: data.isActive, published_at: data.isActive ? new Date().toISOString() : null, created_by: context.userId,
    }).select("id").single();
    if (error || !policy) throw new Error(error?.message ?? "Could not publish the policy.");
    await logActivity(sb, context.userId, "policy", policy.id, "created", `Published policy: ${data.title}`);
    return { id: policy.id };
  });

export const acknowledgePolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => acknowledgePolicySchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const employeeId = await getEmployeeId(sb, context.userId);
    const current = await sb.from("hr_policies").select("*").eq("id",data.policyId).maybeSingle();
    const policy = current.data;
    if (current.error || !policy?.is_active || policy.version !== data.version ||
        !policy.published_at || !(Date.parse(policy.published_at) <= Date.now())) {
      throw new Error("This policy is unavailable or changed. Refresh and review the published version.");
    }
    if(policy.document_node_id) await checkPolicyFile(sb,policy.document_node_id,policy.document_version ?? null);
    const receipt = { policy_id: data.policyId, employee_id: employeeId, policy_version: data.version };
    const inserted = await sb.from("hr_policy_acknowledgements").insert(receipt);
    if (inserted.error && inserted.error.code !== "23505") throw new Error("Could not record acknowledgement.");
    const saved = await sb.from("hr_policy_acknowledgements").select("employee_id,policy_id,policy_version,acknowledged_at,policy:hr_policies(version)")
      .eq("policy_id",data.policyId).eq("employee_id",employeeId).eq("policy_version",data.version).maybeSingle();
    if (saved.error || saved.data?.employee_id !== employeeId || saved.data.policy_id !== data.policyId ||
        saved.data.policy_version !== data.version || saved.data.policy?.version !== data.version || !saved.data.acknowledged_at) {
      throw new Error("Acknowledgement could not be verified. Refresh before retrying.");
    }
    if (!inserted.error) await logActivity(sb, context.userId, "policy", data.policyId, "acknowledged", "Acknowledged policy", {version:data.version,employeeId});
    return { policyId: data.policyId, version:data.version, acknowledgedAt:saved.data.acknowledged_at };
  });

export const createOnboardingPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => onboardingPlanSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireOnboarding(sb, context.userId);
    const { data: plan, error } = await sb.from("hr_onboarding_plans").insert({ name: data.name, department_id: data.departmentId, description: data.description, created_by: context.userId }).select("id").single();
    if (error || !plan) throw new Error(error?.message ?? "Could not create the onboarding plan.");
    await logActivity(sb, context.userId, "onboarding_plan", plan.id, "created", `Created onboarding plan: ${data.name}`);
    return { id: plan.id };
  });

export const createOnboardingItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => onboardingItemSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireOnboarding(sb, context.userId);
    const { data: item, error } = await sb.from("hr_onboarding_items").insert({
      plan_id: data.planId, title: data.title, description: data.description, owner_kind: data.ownerKind,
      due_offset_days: data.dueOffsetDays, is_required: data.isRequired,
    }).select("id").single();
    if (error || !item) throw new Error(error?.message ?? "Could not add the onboarding item.");
    await logActivity(sb, context.userId, "onboarding_item", item.id, "created", `Added onboarding step: ${data.title}`);
    return { id: item.id };
  });

export const launchEmployeeOnboarding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => launchOnboardingSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    await requireOnboarding(sb, context.userId);

    const { data: application, error: applicationError } = await sb
      .from("hr_applications")
      .select("id,stage,status,candidate:hr_candidates(full_name,email,phone),posting:hr_job_postings(department_id,department:departments(code))")
      .eq("id", data.applicationId)
      .maybeSingle();
    if (applicationError || !application) throw new Error("Candidate application was not found.");
    if (application.stage !== "hired" || application.status !== "hired") {
      throw new Error("Only a hired candidate can begin employee onboarding.");
    }
    const { data: existingOnboarding, error: existingOnboardingError } = await sb.from("hr_employee_onboardings")
      .select("*,employee:employees(employee_code,user_id)")
      .eq("application_id", data.applicationId).maybeSingle();
    if (existingOnboardingError) throw new Error(existingOnboardingError.message);
    if (existingOnboarding) {
      let checklistIncomplete = false;
      if (existingOnboarding.plan_id || existingOnboarding.provisioning_reviews) {
        const [template, savedItems] = await Promise.all([
          existingOnboarding.plan_id ? sb.from("hr_onboarding_items").select("id").eq("plan_id", existingOnboarding.plan_id) : { data: [], error: null },
          sb.from("hr_employee_onboarding_items").select("source_item_id,title,owner_kind,is_required").eq("onboarding_id", existingOnboarding.id),
        ]);
        checklistIncomplete = Boolean(template.error || savedItems.error ||
          checklistNeedsReview(template.data, savedItems.data, existingOnboarding.provisioning_reviews));
      }
      return {
        employeeId: existingOnboarding.employee_id,
        onboardingId: existingOnboarding.id,
        employeeCode: existingOnboarding.employee?.employee_code ?? null,
        invitationStatus: existingOnboarding.employee?.user_id ? "account_linked" : "pending",
        checklistIncomplete,
        existing: true,
      };
    }

    const { data: acceptedOffer, error: offerError } = await sb.from("hr_offers")
      .select("application_id,status").eq("application_id", data.applicationId).maybeSingle();
    if (offerError || acceptedOffer?.application_id !== data.applicationId || acceptedOffer?.status !== "accepted") {
      throw new Error("Verify the accepted offer for this application before starting onboarding.");
    }

    const departmentId = data.departmentId ?? application.posting?.department_id ?? null;
    let templateItems: Array<{
      id: string; title: string; description: string | null; owner_kind: string;
      due_offset_days: number; is_required: boolean; sort_order: number;
    }> = [];
    if (data.planId) {
      const { data: plan, error: planError } = await sb.from("hr_onboarding_plans")
        .select("department_id").eq("id", data.planId).eq("is_active", true).maybeSingle();
      if (planError || !plan || (plan.department_id && plan.department_id !== departmentId)) {
        throw new Error("Select an active onboarding plan for this department.");
      }
      const { data: items, error: templateError } = await sb.from("hr_onboarding_items")
        .select("id,title,description,owner_kind,due_offset_days,is_required,sort_order")
        .eq("plan_id", data.planId).order("sort_order");
      if (templateError) throw new Error("Could not load onboarding checklist items.");
      templateItems = items ?? [];
    }
    const candidate = application.candidate as { full_name?: string | null; email?: string | null; phone?: string | null } | null;
    const fullName = candidate?.full_name?.trim();
    if (!fullName) throw new Error("The candidate profile is missing a name.");
    const [firstName, ...lastNameParts] = fullName.split(/\s+/);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { findEmployeeAccount, confirmEmployeeLink } = await import("./employee-account.server");
    const matchedUser = await findEmployeeAccount(supabaseAdmin.auth.admin, data.officialEmail);

    if (data.reportingManagerUserId) {
      const { data: manager, error: managerError } = await sb.from("employees").select("user_id")
        .eq("user_id", data.reportingManagerUserId).eq("employment_status", "ACTIVE").maybeSingle();
      if (managerError || !manager || manager.user_id === matchedUser?.id) {
        throw new Error("Select an available active reporting manager other than the new employee.");
      }
    }

    const { data: employee, error: employeeError } = await supabaseAdmin.from("employees").insert({
      user_id: matchedUser?.id ?? null,
      first_name: firstName || null,
      last_name: lastNameParts.join(" ") || null,
      display_name: fullName,
      official_email: data.officialEmail,
      personal_email: candidate?.email ?? null,
      phone: candidate?.phone ?? null,
      designation: data.designation,
      primary_department_id: departmentId,
      reporting_manager_user_id: data.reportingManagerUserId,
      employment_status: matchedUser ? "ACTIVE" : "INVITED",
      date_of_joining: data.startDate,
    }).select("id,employee_code").single();
    if (employeeError?.code === "23505") throw new Error("An employee already exists with this official email.");
    if (employeeError || !employee) throw new Error(employeeError?.message ?? "Could not create the employee profile.");

    if (departmentId) {
      const { error: departmentError } = await supabaseAdmin.from("employee_departments").insert({
        employee_id: employee.id,
        department_id: departmentId,
        is_primary: true,
      });
      if (departmentError) throw new Error(departmentError.message);
    }

    const startedAt = new Date().toISOString();
    const snapshot = provisioningReview(application.posting?.department?.code);
    const onboardingFields = {
      application_id: data.applicationId,
      employee_id: employee.id,
      plan_id: data.planId,
      status: "in_progress",
      started_at: startedAt,
      welcome_kit_status: data.welcomeKitRequired ? "pending" : "not_required",
      created_by: context.userId,
    };
    const create = (fields: typeof onboardingFields & { provisioning_reviews?: typeof snapshot }) =>
      supabaseAdmin.from("hr_employee_onboardings").insert(fields).select("id").single();
    const attempt = await create({ ...onboardingFields, provisioning_reviews: snapshot });
    // Only retry a schema-cache rejection before the pending column is installed.
    const { data: onboarding, error: onboardingError } =
      attempt.error?.code === "PGRST204" && attempt.error.message.includes("provisioning_reviews")
        ? await create(onboardingFields) : attempt;
    if (onboardingError || !onboarding) throw new Error(onboardingError?.message ?? "Could not start onboarding.");

    {
      const start = new Date(data.startDate ?? startedAt.slice(0, 10));
      const planned = templateItems.map((item) => {
        const dueDate = new Date(start);
        dueDate.setUTCDate(dueDate.getUTCDate() + item.due_offset_days);
        const ownerUserId = item.owner_kind === "manager" ? data.reportingManagerUserId : item.owner_kind === "hr" ? context.userId : item.owner_kind === "employee" ? matchedUser?.id ?? null : null;
        return {
          onboarding_id: onboarding.id,
          source_item_id: item.id,
          title: item.title,
          description: item.description,
          owner_kind: item.owner_kind,
          owner_user_id: ownerUserId,
          due_date: dueDate.toISOString().slice(0, 10),
          is_required: item.is_required,
          sort_order: item.sort_order,
        };
      });
      const reviews = snapshot.map((step, index) => ({
        ...step, onboarding_id: onboarding.id, source_item_id: null, owner_kind: "hr",
        owner_user_id: context.userId, due_date: start.toISOString().slice(0, 10),
        is_required: true, sort_order: (planned.at(-1)?.sort_order ?? 0) + index + 1,
      }));
      const items = [...planned, ...reviews];
      const { data: receipt, error: itemError } = await supabaseAdmin.from("hr_employee_onboarding_items")
        .insert(items).select("source_item_id,title,owner_kind,is_required");
      if (itemError || receipt?.length !== items.length || checklistNeedsReview(templateItems, receipt, snapshot)) {
        return {
          employeeId: employee.id, onboardingId: onboarding.id, employeeCode: employee.employee_code,
          invitationStatus: matchedUser ? "account_linked" : "pending", checklistIncomplete: true, existing: false,
        };
      }
    }
    let invitationStatus: "account_linked" | "sent" | "pending" = matchedUser ? "account_linked" : "pending";
    if (!matchedUser) {
      const redirectTo = `${process.env['PUBLIC_APP_URL'] ?? ""}/auth`;
      const invite = await supabaseAdmin.auth.admin.inviteUserByEmail(data.officialEmail, {
        data: { display_name: fullName, employee_id: employee.id },
        ...(redirectTo.startsWith("http") ? { redirectTo } : {}),
      });
      if (!invite.error && invite.data.user?.id) {
        const linked = await confirmEmployeeLink(supabaseAdmin, {
          id: employee.id, official_email: data.officialEmail, employment_status: "INVITED",
        }, invite.data.user.id, false);
        if (linked) invitationStatus = "sent";
      }
    }

    await logActivity(sb, context.userId, "employee_onboarding", onboarding.id, "launched", `Started onboarding for ${fullName}`, { employeeId: employee.id, applicationId: data.applicationId });
    return { employeeId: employee.id, onboardingId: onboarding.id, employeeCode: employee.employee_code, invitationStatus, existing: false };
  });

export const updateEmployeeOnboardingItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => onboardingItemStatusSchema.parse(data))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { data: item, error: itemError } = await sb
      .from("hr_employee_onboarding_items")
      .select("id,status,onboarding_id,owner_user_id,completed_at,onboarding:hr_employee_onboardings(employee_id,status)")
      .eq("id", data.itemId)
      .maybeSingle();
    if (itemError || !item) throw new Error("Onboarding item was not found.");
    const { data: managesOnboarding, error: permissionError } = await sb.rpc("can_manage_onboarding", { _uid: context.userId });
    const isOwner = Boolean(context.userId && item.owner_user_id === context.userId);
    if (!isOwner && (permissionError || managesOnboarding !== true)) {
      throw new Error("You do not have permission to update this onboarding step.");
    }
    if (isOwner && !item.onboarding && data.status === "completed") {
      const result = await sb.rpc("finish_my_onboarding_step", { p_id: data.itemId });
      if (result.error || result.data !== data.itemId) throw new Error("The onboarding step could not be confirmed. Refresh the checklist before retrying.");
      await logActivity(sb, context.userId, "employee_onboarding_item", data.itemId, "status_updated", "Recorded onboarding step status");
      return { id: data.itemId, status: "completed" };
    }
    if (item.onboarding?.status !== "in_progress") {
      throw new Error("Only an active onboarding can be updated.");
    }
    if (item.status === data.status) return { id: item.id, status: item.status };
    const completed = data.status === "completed";
    let write = sb.from("hr_employee_onboarding_items").update({
      status: data.status,
      completed_at: completed ? new Date().toISOString() : null,
      completed_by_user_id: completed ? context.userId : null,
    }).eq("id", data.itemId).eq("status", item.status);
    if (isOwner) write = write.eq("owner_user_id", context.userId);
    const { data: saved, error } = await write.select("id,status").maybeSingle();
    if (error || !saved || saved.status !== data.status) {
      throw new Error("The onboarding step could not be confirmed. Refresh the checklist before retrying.");
    }
    await logActivity(sb, context.userId, "employee_onboarding_item", saved.id, "status_updated", "Recorded onboarding step status");
    return { id: saved.id, status: saved.status };
  });
