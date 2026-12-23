import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
const uuid = z.string().uuid();
export const linkQuoteOriginal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({
        quote: uuid,
        rfq: uuid,
        vendor: uuid,
        node: uuid,
        revision: z.number().int().positive(),
        checksum: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict(),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    for (const permission of ["procurement.view", "procurement.edit", "documents.view"]) {
      const check = await supabase.rpc("has_permission", {
        _user_id: userId,
        _permission_key: permission,
      });
      if (check.error || check.data !== true) throw new Error("Quote evidence access denied.");
    }
    const { data: q, error } = await supabase
      .from("quotations")
      .select("rfq_id,vendor_id,status,source_file_path,rfqs!inner(project_id)")
      .eq("id", data.quote)
      .single();
    if (
      error ||
      !q?.rfqs ||
      q.rfq_id !== data.rfq ||
      q.vendor_id !== data.vendor ||
      q.status !== "NEEDS_REVIEW" ||
      q.source_file_path !== null
    )
      throw new Error("Quotation changed or unavailable. Refresh before linking.");
    const file = await supabase
      .from("drive_nodes")
      .select(
        "node_type,is_trashed,project_id,current_version,sha256_checksum,storage_bucket,storage_path",
      )
      .eq("id", data.node)
      .single();
    const f = file.data;
    if (
      file.error ||
      !f ||
      f.node_type !== "FILE" ||
      f.is_trashed ||
      f.project_id !== q.rfqs.project_id ||
      f.current_version !== data.revision ||
      f.sha256_checksum !== data.checksum ||
      f.storage_bucket !== "project-drive" ||
      !f.storage_path
    )
      throw new Error("Check the file's project, revision and Vault access.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bind = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as (
      name: "bind_supplier_quote_original",
      args: Record<string, string | number>,
    ) => Promise<{ data: string | null; error: { code: string } | null }>;
    const result = await bind("bind_supplier_quote_original", {
      p_actor: userId,
      p_quote: data.quote,
      p_rfq: data.rfq,
      p_vendor: data.vendor,
      p_node: data.node,
      p_revision: data.revision,
      p_checksum: data.checksum,
    });
    if (result.error?.code === "PGRST202")
      throw new Error("Quote linking awaits backend activation.");
    if (result.error || result.data !== data.quote)
      throw new Error(
        "Could not confirm the link. Refresh and check the original before retrying.",
      );
    const saved = await supabase
      .from("quotations")
      .select("source_file_path")
      .eq("id", data.quote)
      .single();
    if (saved.error || saved.data?.source_file_path !== f.storage_path)
      throw new Error("Link could not be verified. Refresh the quotation before retrying.");
    return data.quote;
  });
