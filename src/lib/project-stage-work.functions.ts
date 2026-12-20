import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();
const project = z.object({ projectId: uuid });

export const readProjectStageWorkAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => project.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await (context.supabase as any).rpc(
      "project_stage_work_available",
      { p_project: data.projectId },
    );
    if (error?.code === "PGRST202" || error?.code === "42883") return false;
    if (error) throw new Error("Stage actions could not be verified.");
    return allowed === true;
  });

export const advanceProjectStageWork = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    project
      .extend({
        recordId: uuid,
        action: z.enum(["START", "SUBMIT_REVIEW"]),
        expectedUpdatedAt: z.string().datetime({ offset: true }),
        note: z.string().trim().max(4000).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: status, error } = await (context.supabase as any).rpc(
      "advance_project_stage_work",
      {
        p_project: data.projectId,
        p_record: data.recordId,
        p_action: data.action,
        p_expected_updated_at: data.expectedUpdatedAt,
        p_note: data.note,
      },
    );
    if (error?.code === "P0001") throw new Error(error.message);
    const expected = data.action === "START" ? "IN_PROGRESS" : "IN_REVIEW";
    if (error || status !== expected)
      throw new Error("The stage change could not be confirmed. Refresh before retrying.");
    return expected;
  });

export const listMyProjectStageReviewIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => project.parse(input))
  .handler(async ({ data, context }) => {
    const { data: ids, error } = await (context.supabase as any).rpc(
      "list_my_project_stage_review_ids",
      { p_project: data.projectId },
    );
    if (error?.code === "PGRST202" || error?.code === "42883") return [];
    if (error) throw new Error("Stage review assignments could not be loaded.");
    return z.array(uuid).parse(ids);
  });

export const reviewProjectStageWork = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    project
      .extend({
        recordId: uuid,
        decision: z.enum(["COMPLETE", "REQUEST_REWORK", "PROPOSE_HANDOVER"]),
        expectedUpdatedAt: z.string().datetime({ offset: true }),
        note: z.string().trim().min(3).max(4000),
        evidenceId: uuid.nullable(),
        evidenceVersion: z.number().int().positive().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: status, error } = await (context.supabase as any).rpc(
      "review_project_stage_work",
      {
        p_project: data.projectId,
        p_record: data.recordId,
        p_decision: data.decision,
        p_expected_updated_at: data.expectedUpdatedAt,
        p_note: data.note,
        p_evidence: data.evidenceId,
        p_evidence_version: data.evidenceVersion,
      },
    );
    if (error?.code === "P0001") throw new Error(error.message);
    const expected =
      data.decision === "COMPLETE"
        ? "COMPLETE"
        : data.decision === "PROPOSE_HANDOVER"
          ? "HANDOVER_REQUESTED"
          : "IN_PROGRESS";
    if (error || status !== expected)
      throw new Error("The review decision could not be confirmed. Refresh the stage.");
    return expected;
  });

export const listProjectStageHandovers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => project.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "list_project_stage_handover_actions",
      { p_project: data.projectId },
    );
    if (error?.code === "PGRST202" || error?.code === "42883") return [];
    if (error) throw new Error("Pending stage handovers could not be loaded.");
    return z
      .array(
        z.object({
          stage_record_id: uuid,
          evidence_version: z.number().int().positive(),
          evidence_name: z.string().nullable(),
          request_note: z.string(),
          may_accept: z.boolean(),
        }),
      )
      .parse(rows);
  });

export const decideProjectStageHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    project
      .extend({
        recordId: uuid,
        note: z.string().trim().min(3).max(4000),
        accept: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: saved, error } = await (context.supabase as any).rpc(
      "accept_project_stage_handover",
      {
        p_project: data.projectId,
        p_record: data.recordId,
        p_note: data.note,
        p_accept: data.accept,
      },
    );
    if (error?.code === "P0001") throw new Error(error.message);
    if (error || saved !== true) throw new Error("The handover decision could not be confirmed.");
    return true;
  });

const stageScope = project.extend({ recordId: uuid });

export const readProjectStageAssignmentCandidates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => stageScope.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "project_stage_assignment_candidates",
      {
        p_project: data.projectId,
        p_record: data.recordId,
      },
    );
    if (error?.code === "PGRST202" || error?.code === "42883") return [];
    if (error) throw new Error("Eligible project team members could not be loaded.");
    return z
      .array(
        z.object({
          employee_id: uuid,
          employee_name: z.string().nullable(),
          may_own: z.boolean(),
          may_review: z.boolean(),
        }),
      )
      .parse(rows);
  });

export const assignProjectStagePeople = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    stageScope
      .extend({
        ownerId: uuid,
        reviewerId: uuid,
        expectedUpdatedAt: z.string().datetime({ offset: true }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: saved, error } = await (context.supabase as any).rpc(
      "assign_project_stage_people",
      {
        p_project: data.projectId,
        p_record: data.recordId,
        p_owner: data.ownerId,
        p_reviewer: data.reviewerId,
        p_expected_updated_at: data.expectedUpdatedAt,
      },
    );
    if (error?.code === "P0001") throw new Error(error.message);
    if (error || saved !== true) throw new Error("Stage assignments could not be confirmed.");
    return true;
  });

export const listMyProjectLifecycleWork = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "list_my_project_lifecycle_work",
    );
    if (error?.code === "PGRST202" || error?.code === "42883") return [];
    if (error) throw new Error("Assigned lifecycle work could not be loaded.");
    return z
      .array(
        z.object({
          project_id: uuid,
          project_name: z.string(),
          stage_record_id: uuid,
          stage_code: z.string(),
          stage_title: z.string(),
          stage_status: z.string(),
          action: z.enum(["OWNER_WORK", "REVIEW", "ACCEPT_HANDOVER"]),
        }),
      )
      .parse(rows);
  });
