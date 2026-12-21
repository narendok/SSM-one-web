import { z } from "zod";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lotStockBucket } from "@/lib/inventory";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PermissionGate } from "@/components/PermissionGate";
export const Route = createFileRoute("/_authenticated/stores/inventory")({
  validateSearch: (search: Record<string, unknown>) => ({
    grn: z.string().uuid().optional().catch(undefined).parse(search.grn),
  }),
  component: StoresInventoryPage,
});
function StoresInventoryPage() {
  return (
    <PermissionGate
      permission="inventory.view"
      fallback={
        <div className="p-6 text-sm text-muted-foreground">
          You do not have access to inventory records.
        </div>
      }
    >
      <StoresInventoryContent />
    </PermissionGate>
  );
}
function StoresInventoryContent() {
  const { grn } = Route.useSearch();
  const [bucket, setBucket] = useState("all");
  const [search, setSearch] = useState("");
  const {
    data: lots = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["inventory_lots", grn ?? "all"],
    queryFn: async () => {
      const query = supabase.from("inventory_lots");
      const fields = "id,reel_id,lot_number,quantity_available,quality_status,created_at,component:components(part_number,manufacturer),location:locations(label)";
      const lotsQuery = grn
        ? query.select(`${fields},receipt_item:goods_receipt_items!inner(grn_id,receipt:goods_receipt_notes(id,grn_number))`)
            .eq("receipt_item.grn_id", grn)
        : query.select(`${fields},receipt_item:goods_receipt_items(grn_id,receipt:goods_receipt_notes(id,grn_number))`);
      const { data, error } = await lotsQuery.order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const term = search.trim().toLowerCase();
  const visibleLots = lots.filter((lot) =>
    (!grn || lot.receipt_item?.grn_id === grn) &&
    (bucket === "all" || lotStockBucket(lot.quality_status) === bucket) &&
    (!term || [
      lot.component?.part_number,
      lot.lot_number,
      lot.reel_id,
      lot.location?.label,
      lot.receipt_item?.receipt?.grn_number,
    ].some((value) => value?.toLowerCase().includes(term))),
  );
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold">Stores inventory</h1>
        <p className="text-sm text-muted-foreground">
          Lot-level stock, status, and receiving traceability.
        </p>
      </div>
      {grn && <Button asChild variant="link" className="px-0"><Link to="/stores/inventory" search={{ grn: undefined }}>Show all receipts</Link></Button>}
      <label className="block max-w-xs space-y-1 text-sm font-medium">
        <span>Stock status</span>
        <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={bucket} onChange={(event) => setBucket(event.target.value)}>
          <option value="all">All lots</option>
          <option value="released">Released</option>
          <option value="held">On hold</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>
      <label className="block max-w-sm space-y-1 text-sm font-medium">
        <span>Find a lot</span>
        <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Part, lot, reel, location or GRN" />
      </label>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Part</TableHead>
              <TableHead>Lot / reel</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Lot balance</TableHead>
              <TableHead>Usable quantity</TableHead>
              <TableHead>Quality status</TableHead>
              <TableHead>Receipt</TableHead>
              <TableHead>Lot recorded</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  Inventory lots could not be loaded.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center">
                  Loading…
                </TableCell>
              </TableRow>
            ) : visibleLots.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {grn && !lots.some((lot) => lot.receipt_item?.grn_id === grn) ? "No accessible lots for this receipt." : lots.length ? "No lots match your search and stock status." : "No lot records yet. Receive material through GRN to create traceable stock."}
                </TableCell>
              </TableRow>
            ) : (
              visibleLots.map((lot) => {
                const receipt = lot.receipt_item?.receipt;
                const released = lotStockBucket(lot.quality_status) === "released";
                return (
                <TableRow key={lot.id}>
                  <TableCell>
                    <div className="font-medium">{lot.component?.part_number ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">
                      {lot.component?.manufacturer ?? ""}
                    </div>
                  </TableCell>
                  <TableCell>{lot.reel_id ?? lot.lot_number ?? "—"}</TableCell>
                  <TableCell>{lot.location?.label ?? "—"}</TableCell>
                  <TableCell>{lot.quantity_available ?? "—"}</TableCell>
                  <TableCell>{released ? lot.quantity_available ?? "—" : 0}</TableCell>
                  <TableCell>
                    <Badge
                      variant={released ? "secondary" : "destructive"}
                    >
                      {lot.quality_status?.replaceAll("_", " ") ?? "Unknown"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {receipt ? <>
                      <PermissionGate permission="procurement.view" fallback={<span>{receipt.grn_number}</span>}>
                        <Link className="text-primary hover:underline" to="/procurement/inward" search={{ grn: receipt.id, order: undefined }}>
                          {receipt.grn_number}
                        </Link>
                      </PermissionGate>
                      <PermissionGate permission="quality.view">
                        <Link className="ml-2 text-xs text-primary hover:underline" to="/quality/incoming" search={{ grn: receipt.id, inspection: undefined }}>View inspections</Link>
                      </PermissionGate>
                    </> : "—"}
                  </TableCell>
                  <TableCell>{new Date(lot.created_at).toLocaleDateString("en-IN")}</TableCell>
                </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
