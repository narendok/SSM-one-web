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
