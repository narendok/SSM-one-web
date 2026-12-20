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
    const query = data.id
      ? (supabaseAdmin.from(data.table) as any).update(data.payload).eq("id", data.id)
      : (supabaseAdmin.from(data.table) as any).insert({ ...data.payload, created_by: context.userId });
    const { data: saved, error } = await query.select("id").single();
    if (error || !saved) throw new Error(error?.message ?? "Could not save the record.");
    return saved as { id: string };
  });
