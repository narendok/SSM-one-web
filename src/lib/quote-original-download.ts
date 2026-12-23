import { supabase } from "@/integrations/supabase/client";
import { sha256Hex } from "@/lib/drive";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const evidence = z.object({
  revision: z.number().int().positive(),
  storage_path: z.string().min(1),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
// Narrow pending read contract until database types are regenerated.
type EvidenceClient = SupabaseClient<{
  public: {
    Tables: {
      supplier_quote_originals: {
        Row: z.infer<typeof evidence> & { quotation_id: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: {};
    Functions: {};
  };
}>;
export async function downloadOriginal(quoteId: string, expectedPath: string, actorId: string) {
  const verifyActor = async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !actorId || data.user?.id !== actorId)
      throw new Error("Account changed. Reopen the quotation.");
  };
  await verifyActor();
  const { data, error } = await (supabase as unknown as EvidenceClient)
    .from("supplier_quote_originals")
    .select("revision,storage_path,checksum")
    .eq("quotation_id", quoteId)
    .maybeSingle();
  if (error?.code === "PGRST205" || error?.code === "42703")
    throw new Error("Original download awaits backend activation.");
  const record = evidence.safeParse(data);
  if (error || !record.success || record.data.storage_path !== expectedPath)
    throw new Error("Pinned revision unavailable. Check the quotation and Vault permissions.");
  const { storage_path: path, checksum, revision } = record.data;
  const file = await supabase.storage.from("project-drive").download(path);
  if (file.error || !file.data?.size)
    throw new Error("Original unavailable. Check Vault file access.");
  if ((await sha256Hex(file.data)) !== checksum)
    throw new Error("The original has changed. Download stopped. Request a file review.");
  await verifyActor();
  const extension = path.match(/\.(pdf|xlsx?|docx?|csv|png|jpe?g)$/i)?.[0] ?? ".bin";
  return {
    file: file.data,
    revision,
    filename: "supplier-quote-" + quoteId + "-v" + revision + extension,
  };
}
