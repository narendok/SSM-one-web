import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();
const startInput = z.object({ projectId: uuid, templateId: uuid, requestKey: uuid });
const acknowledgement = z.object({
  project_id: uuid,
  template_id: uuid,
  template_version: z.number().int().positive(),
  state: z.literal("DRAFT"),
  stage_record_ids: z.array(uuid).min(1),
  task_ids: z.array(uuid).min(1),
});

export const createProjectStageDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => startInput.parse(data))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: result, error } = await db.rpc("generate_project_lifecycle_draft", {
      p_project_id: data.projectId,
      p_template_id: data.templateId,
      p_request_key: data.requestKey,
    });
    if (error) {
      throw new Error(
        error.code === "P0001"
          ? error.message
          : "Lifecycle draft could not be confirmed. Retry the same request.",
      );
    }
    const parsed = acknowledgement.safeParse(result);
    if (
      !parsed.success ||
      parsed.data.project_id !== data.projectId ||
      parsed.data.template_id !== data.templateId ||
      parsed.data.task_ids.length !== parsed.data.stage_record_ids.length ||
      new Set(parsed.data.stage_record_ids).size !== parsed.data.stage_record_ids.length ||
      new Set(parsed.data.task_ids).size !== parsed.data.task_ids.length
    ) {
      throw new Error("The lifecycle draft result could not be verified.");
    }
    const expected = parsed.data;
    const receipt = await db
      .from("project_lifecycle_generation_requests")
      .select("result")
      .eq("request_key", data.requestKey)
      .eq("project_id", data.projectId)
      .eq("template_id", data.templateId)
      .eq("requested_by", context.userId)
      .maybeSingle();
    const stored = acknowledgement.safeParse(receipt.data?.result);
    if (
      receipt.error ||
      !stored.success ||
      JSON.stringify(stored.data) !== JSON.stringify(expected)
    ) {
      throw new Error("The lifecycle draft receipt could not be verified. Retry the same request.");
    }
    return { stages: expected.stage_record_ids.length, version: expected.template_version };
  });
