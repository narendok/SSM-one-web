import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ScarPreview } from "./ScarPreview";

type Inspection = { id: string; vendor_id: string | null; grn_id: string };

export function InspectionNcr({ actorId, item }: { actorId: string; item: Inspection }) {
  const { id, vendor_id: vendor, grn_id: grn } = item;
  const query = useQuery({
    queryKey: ["supplier_ncrs", actorId, "inspection", id, grn, vendor],
    enabled: !!vendor && !!grn,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_ncrs")
        .select("id,ncr_number,grn_id,vendor_id,inspection_id")
        .eq("inspection_id", id).limit(2);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!vendor || !grn) return <p>Check the inspection supplier and receipt.</p>;
  if (query.isFetching || query.isPending) return <p role="status">Checking supplier NCR…</p>;
  const row = query.data?.[0];
  const warning = query.isError ? "Could not check supplier NCR."
    : !row ? "No linked NCR visible. Check with QA before creating another."
    : query.data?.length !== 1 ? "Multiple NCRs linked. Review with QA."
    : row.inspection_id !== id || row.grn_id !== grn || row.vendor_id !== vendor
      ? "NCR source mismatch. Review with QA." : null;
  if (warning || !row) return <div className="max-w-52 text-xs" role="status">{warning}
    <button className="ml-1 text-primary underline" onClick={() => void query.refetch()}>Recheck NCR</button>
  </div>;
  return <div className="mt-2 text-xs">{row.ncr_number}
    <ScarPreview actorId={actorId} id={row.id} inspection={id} grn={grn} vendor={vendor} />
  </div>;
}
