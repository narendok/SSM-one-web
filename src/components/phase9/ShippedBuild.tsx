import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export function ShippedBuild({ dispatchId, unitId, expanded = false }: {
  dispatchId: string | null;
  unitId: string | null;
  expanded?: boolean;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(expanded);
  const build = useQuery({
    queryKey: ["service-shipped-build", user?.id, dispatchId, unitId],
    enabled: Boolean(open && user && dispatchId && unitId),
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("production_dispatch_units")
        .select("*,dispatch:production_dispatches!inner(status)")
        .eq("dispatch_id", dispatchId!).eq("production_unit_id", unitId!)
        .eq("dispatch.status", "DISPATCHED").maybeSingle();
      if (error || !data || data.dispatch_id !== dispatchId || data.production_unit_id !== unitId ||
          data.dispatch?.status !== "DISPATCHED") throw new Error("Shipment unavailable");
      return data;
    },
  });
  if (!dispatchId || !unitId || !user) return expanded ? <p>Matching shipment unavailable.</p> : null;
  return <div className="text-sm">
    {!expanded && <Button size="sm" variant="link" className="h-auto px-0" aria-expanded={open}
      onClick={() => setOpen(!open)}>{open ? "Hide shipped build" : "View shipped build"}</Button>}
    {open && (build.isError ? <p role="alert">Shipment unavailable. <Button variant="link" onClick={() => build.refetch()}>Retry</Button></p>
      : build.isPending ? <p role="status">Checking shipment…</p>
      : !build.data.shipped_eol_id ? <p>No EOL snapshot recorded at dispatch.</p>
      : <dl className="grid grid-cols-[auto_1fr] gap-x-3 break-words">
          <dt>Hardware at dispatch</dt><dd>{build.data.shipped_hw_revision?.trim() || "Not recorded"}</dd>
          <dt>Firmware at dispatch</dt><dd>{build.data.shipped_fw_revision?.trim() || "Not recorded"}</dd>
        </dl>)}
  </div>;
}
