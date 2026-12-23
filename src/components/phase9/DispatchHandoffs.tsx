import { completeDispatchUnits, dispatchUnitColumns } from "@/lib/dispatch-units";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { readInventoryPages } from "@/lib/assignment-pages";
import { productionCustomerLabel } from "@/lib/production-customers";
import { PermissionGate } from "@/components/PermissionGate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Handoff = {
  id: string; dispatch_number: string; customer_id: string | null;
  dispatched_at: string | null; carrier_name: string | null; tracking_reference: string | null;
  customer: { id: string; legal_name: string; display_name: string | null; customer_code: string } | null;
  unit_count: {count:number}[];
  units: Array<{ production_unit_id: string; unit: { serial_number: string } | null;
    shipped_hw_revision?: string | null; shipped_fw_revision?: string | null; shipped_eol_id?: string | null }>;
};

export function DispatchHandoffs() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["service-dispatch-handoffs", user?.id],
    enabled: Boolean(user?.id),
    retry: false,
    queryFn: async () => {
      const read = (snapshot: boolean) => readInventoryPages(async (start, end) => {
        const columns = "id,dispatch_number,customer_id,dispatched_at,carrier_name,tracking_reference,customer:customers(id,legal_name,display_name,customer_code),unit_count:production_dispatch_units(count),units:production_dispatch_units(" + dispatchUnitColumns(snapshot) + ")";
        const { data, count, error } = await supabase.from("production_dispatches")
          .select(columns, { count: "exact" }).eq("status", "DISPATCHED")
          .order("dispatched_at", { ascending: false }).order("id").range(start, end);
        if (error) throw error;
        return { data: data && await completeDispatchUnits(data as unknown as Handoff[], snapshot), count };
      });
      try { return await read(true); }
      catch (error) {
        const code = (error as { code?: string })?.code;
        if (code !== "42703" && code !== "PGRST204") throw error;
        return read(false);
      }
    },
  });
  const term = search.trim().toLowerCase();
  const visible = (query.data ?? []).filter(item => !term || [item.dispatch_number, item.customer_id,
    item.customer?.legal_name, item.customer?.display_name, item.customer?.customer_code, item.tracking_reference,
    ...item.units.map(line => line.unit?.serial_number)].some(value => value?.toLowerCase().includes(term)));
  return <Card>
    <CardHeader><CardTitle>Production dispatch handoffs</CardTitle>
      <CardDescription>Dispatched units and their recorded build details. Dispatch does not confirm customer receipt.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      <Input type="search" aria-label="Search dispatch handoffs" placeholder="Search dispatch, customer, tracking or serial" value={search} onChange={event => setSearch(event.target.value)} />
      {query.isPending ? <p role="status">Loading dispatches…</p> : query.isError ?
        <p role="alert">Dispatch handoffs unavailable. <Button variant="link" onClick={() => void query.refetch()}>Retry</Button></p> :
        !query.data?.length ? <p>No dispatched shipments are visible.</p> :
        !visible.length ? <p role="status">No handoffs match your search.</p> :
        visible.map(item => <section key={item.id} className="space-y-2 border-t pt-3">
          <h3 className="font-medium">{item.dispatch_number} · {productionCustomerLabel(item.customer, item.customer_id)}</h3>
          <p className="text-sm text-muted-foreground">{item.dispatched_at?.slice(0, 10) ?? "Date unavailable"} · {item.carrier_name ?? "Carrier not recorded"} · {item.tracking_reference ?? "Tracking not recorded"}</p>
          <ul className="space-y-1 text-sm">{item.units?.map(line => <li key={line.production_unit_id}>
            {line.unit?.serial_number ?? "Serial unavailable"} · HW {line.shipped_hw_revision || "not recorded"} · FW {line.shipped_fw_revision || "not recorded"}
            {!line.shipped_eol_id && " · EOL snapshot not recorded"}
            {line.unit?.serial_number && <Button asChild variant="link" size="sm">
              <Link to="/customer-service/complaints" search={{ queue: "all", shipment: item.id, unit: line.production_unit_id }}
                aria-label={"Complaint history for " + line.unit.serial_number}>Unit history</Link>
            </Button>}
            {line.unit?.serial_number && <PermissionGate permission="customer_service.edit">
              <Button asChild variant="link" size="sm">
                <Link to="/customer-service" search={{ dispatch: item.id, unit: line.production_unit_id }}
                  aria-label={"Register complaint for " + line.unit.serial_number}>Report unit issue</Link>
              </Button>
            </PermissionGate>}
          </li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><Link to="/customer-service/complaints" search={{ queue: "all", shipment: item.id }}>View complaints</Link></Button>
            <PermissionGate permission="customer_service.edit"><Button asChild size="sm"><Link to="/customer-service" search={{ dispatch: item.id }}>Register complaint</Link></Button></PermissionGate>
          </div>
        </section>)}
    </CardContent>
  </Card>;
}
