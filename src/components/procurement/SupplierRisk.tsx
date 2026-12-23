import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

type Flag = { vendor_id: string; open_count: number };
const db = supabase as unknown as {
  rpc(name: "supplier_review_flags", args: { p_vendors: string[] }):
    PromiseLike<{ data: Flag[] | null; error: unknown }>;
};

export function useSupplierRisk(actor: string | undefined, ids: string[]) {
  return useQuery({
    queryKey: ["supplier-risk", actor, ids],
    enabled: Boolean(actor && ids.length), retry: false, refetchInterval: 300000,
    queryFn: async () => {
      const flags: Record<string, number> = {};
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const { data, error } = await db.rpc("supplier_review_flags", { p_vendors: batch });
        if (error || !data) throw new Error("Supplier review status unavailable");
        for (const row of data) {
          if (batch.includes(row.vendor_id) && row.open_count >= 2) flags[row.vendor_id] = row.open_count;
        }
      }
      return flags;
    },
  });
}

export function SupplierRisk({ count }: { count?: number }) {
  return count ? <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
    Review with QA · {count} open claims over seven days without complete response evidence
  </p> : null;
}
