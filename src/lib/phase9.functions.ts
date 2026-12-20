import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { phase9WritePermissions, type Phase9Table } from "@/lib/phase9-permissions";

export const savePhase9Record = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { table: Phase9Table; id?: string; payload: Record<string, unknown> }) => input)
  .handler(async ({ data, context }) => {
    const { data: allowed, error: accessError } = await context.supabase.rpc("has_permission", { _user_id: context.userId, _permission_key: phase9WritePermissions[data.table] });
    if (accessError || !allowed) throw new Error("You do not have permission to manage this record.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let payload = data.payload;
    if (data.table === "customer_complaints" && !data.id) {
      const { title, description, severity, response_due_date, closure_due_date } = payload;
      if (typeof title !== "string" || !title.trim() || typeof description !== "string" || !description.trim() || !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(String(severity))) {
        throw new Error("Enter a complaint title, description and severity.");
      }
      if (typeof response_due_date === "string" && typeof closure_due_date === "string" && closure_due_date < response_due_date) {
        throw new Error("Closure due date must be on or after the response due date.");
      }
      payload = { title: title.trim(), description: description.trim(), severity, response_due_date, closure_due_date };
    }
    const query = data.id
      ? (supabaseAdmin.from(data.table) as any).update(data.payload).eq("id", data.id)
      : (supabaseAdmin.from(data.table) as any).insert({ ...payload, created_by: context.userId });
    const { data: saved, error } = await query.select("id").single();
    if (error || !saved) throw new Error(error?.message ?? "Could not save the record.");
    return saved as { id: string };
  });
