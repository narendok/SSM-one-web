import { revisionParameter } from "./revision-parameter";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const timestamp = z.string().datetime({ offset: true });
const source = z.object({
  baseline_number: z.string(),
  requirement_revision: z.number().int().positive(),
  specification_number: z.string(),
  specification_revision: z.number().int().positive(),
  opportunity_number: z.string(),
  enquiry_number: z.string().nullable(),
  signed_at: timestamp,
  started_at: timestamp,
  start_decision: z.enum(["RESEARCH_POC", "DIRECT_PILOT"]),
  workstreams: z.array(z.string()),
  parameter_count: z.number().int().nonnegative(),
  signed_parameters: z.array(revisionParameter),
  signed_scope: z.object({
    requirementSummary: z.string(),
    developmentScope: z.string(),
    powerAndUnits: z.string(),
    interfaces: z.string(),
    connectivityAndGnss: z.string(),
    environmentAndIp: z.string(),
    requestedStandards: z.string(),
    exclusions: z.string(),
  }).partial().optional(),
});

export const readProjectApprovedBaselineSource = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ projectId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "read_project_approved_baseline_source",
      { p_project: data.projectId },
    );
    if (error?.code === "42883" || error?.code === "PGRST202") return null;
    if (error) throw new Error("The approved project source could not be loaded.");
    return z.array(source).max(1).parse(rows)[0] ?? null;
  });
