import { it, vi, expect } from "vitest";
import { linkQuoteOriginal } from "./quote-original.functions";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
it.each([
  "ok",
  "permission",
  "project",
  "stale",
  "wrong vendor",
  "already linked",
  "inactive backend",
  "readback",
])("binds the actor and revision (%s)", async (scenario) => {
  rpc
    .mockReset()
    .mockResolvedValue(
      scenario === "inactive backend" ? { error: { code: "PGRST202" } } : { data: "q" },
    );
  const data = { node: "n", rfq: "r", vendor: "v", quote: "q", revision: 2, checksum: "c" };
  let seen = false;
  const from = (table: string) => ({
    select() {
      return this;
    },
    eq() {
      return this;
    },
    single: async () => {
      if (table === "drive_nodes")
        return {
          data: {
            node_type: "FILE",
            is_trashed: false,
            project_id: scenario === "project" ? "other" : "p",
            current_version: scenario === "stale" ? 3 : 2,
            sha256_checksum: "c",
            storage_bucket: "project-drive",
            storage_path: "x",
          },
        };
      if (seen) return { data: { source_file_path: scenario === "readback" ? "different" : "x" } };
      seen = true;
      return {
        data: {
          rfq_id: "r",
          vendor_id: scenario === "wrong vendor" ? "other" : "v",
          status: "NEEDS_REVIEW",
          source_file_path: scenario === "already linked" ? "existing" : null,
          rfqs: { project_id: "p" },
        },
      };
    },
  });
  const handler = linkQuoteOriginal as unknown as (args: unknown) => Promise<string>;
  const result = handler({
    data,
    context: {
      userId: "actor",
      supabase: { from, rpc: async () => ({ data: scenario !== "permission" }) },
    },
  });
  if (scenario === "ok") await expect(result).resolves.toBe("q");
  else
    await expect(result).rejects.toThrow(
      scenario === "inactive backend"
        ? /activation/
        : scenario === "readback"
          ? /verified/
          : /access|unavailable/,
    );
  if (["ok", "inactive backend", "readback"].includes(scenario))
    expect(rpc).toHaveBeenCalledWith("bind_supplier_quote_original", {
      p_actor: "actor",
      p_quote: "q",
      p_node: "n",
      p_rfq: "r",
      p_vendor: "v",
      p_revision: 2,
      p_checksum: "c",
    });
  else expect(rpc).not.toHaveBeenCalled();
});
