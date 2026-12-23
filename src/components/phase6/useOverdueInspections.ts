import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { iqcCutoff, iqcQueue } from "./iqcQueue";

export function useOverdueInspections(actorId: string, grn?: string, inspection?: string) {
  return useQuery({
    queryKey: ["incoming_inspections", actorId, grn ?? "all", inspection ?? null, "overdue-count"],
    refetchInterval: 60000,
    queryFn: async () => {
      const query = supabase.from("incoming_inspections").select("id", { count: "exact", head: true });
      const { count, error } = await iqcQueue(query, grn, inspection, iqcCutoff(Date.now()));
      if (error || count == null) throw new Error("Inspection count unavailable");
      return count;
    },
  });
}
