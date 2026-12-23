import {useAuth} from "@/hooks/useAuth";
import {PermissionGate} from "@/components/PermissionGate";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, Download, PackageSearch, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  fetchGrns,
  fetchPurchaseOrders,
  purchaseDay,
  formatMoney,
  pendingLines,
  rejectedLines,
} from "@/lib/procurement";

export const Route = createFileRoute("/_authenticated/procurement/pending")({
  component: () => <PermissionGate permission="procurement.view"><PendingDeliveriesPage /></PermissionGate>,
  head: () => ({
    meta: [
      { title: "Pending deliveries | PartsBench" },
      { name: "description", content: "Every part still owed by vendors across open purchase orders, with overdue alerts and rejections." },
      { property: "og:title", content: "Pending deliveries | PartsBench" },
      { property: "og:description", content: "Track undelivered purchase order lines, overdue shipments and rejected goods in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function PendingDeliveriesPage(){const {user}=useAuth();return user?<Register key={user.id} actor={user.id}/>:null}
function Register({actor}:{actor:string}){
 const {data:today=purchaseDay()}=useQuery({queryKey:["purchase-calendar"],queryFn:async()=>purchaseDay(),refetchInterval:60000});
  const ordersQuery = useQuery({ queryKey: ["purchase_orders", actor], queryFn: fetchPurchaseOrders,refetchInterval:300000 });
  const grnsQuery = useQuery({ queryKey: ["grns", "pending",actor], queryFn: () => fetchGrns() });

  const [search, setSearch] = useState("");
  const [vendor, setVendor] = useState("all");

  const [windowFilter,setWindowFilter]=useState("all");
 const lines=useMemo(()=>pendingLines(ordersQuery.isSuccess?ordersQuery.data:[],today),[ordersQuery.data,ordersQuery.isSuccess,today]);
  const rejections = useMemo(() => rejectedLines(grnsQuery.data ?? []), [grnsQuery.data]);

  const vendors = useMemo(() => {
    const set = new Map<string, string>();
    lines.forEach((l) => l.po.vendor && set.set(l.po.vendor.id, l.po.vendor.name));
    return [...set.entries()];
  }, [lines]);

  const filtered = useMemo(
    () =>
      lines.filter((l) => {
        if(windowFilter==="late"&&!l.overdue)return false;
        if(windowFilter==="due"&&(l.days===null||l.days<0||l.days>2))return false;
        if(windowFilter==="missing"&&l.days!==null)return false;
        if (vendor !== "all" && l.po.vendor_id !== vendor) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          l.item.mpn.toLowerCase().includes(q) ||
          (l.item.description ?? "").toLowerCase().includes(q) ||
          l.po.po_number.toLowerCase().includes(q) ||
          (l.po.vendor?.name ?? "").toLowerCase().includes(q)
        );
      }),
    [lines, vendor, search,windowFilter],
  );

  const overdueCount = filtered.filter((l) => l.overdue).length;
  const pendingUnits = filtered.reduce((s, l) => s + l.pending, 0);
  const pendingValues = new Map<string, number>();
  for (const { po, item, pending } of filtered) {
    pendingValues.set(po.currency, (pendingValues.get(po.currency) ?? 0) + pending * item.unit_cost);
  }

  function exportCsv() {
    const header = ["PO", "Vendor", "MPN", "Description", "Ordered", "Received", "Rejected", "Pending", "Currency", "Unit cost", "Pending value", "Expected", "Overdue"];
    const rows = filtered.map((l) => [
      l.po.po_number,
      l.po.vendor?.name ?? "",
      l.item.mpn,
      l.item.description ?? "",
      l.item.quantity_ordered,
      l.item.quantity_received,
      l.item.quantity_rejected,
      l.pending,
      l.po.currency,
      l.item.unit_cost,
      l.pending * l.item.unit_cost,
      l.po.expected_delivery_date ?? "",
      l.overdue ? "YES" : "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => {
        const text = String(cell ?? "");
        const safeText = typeof cell === "string" && /^(?:[\t\r\n]|\s*[=+@-])/.test(text)
          ? "'" + text
          : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      }).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pending-deliveries-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Pending deliveries</h1>
          <p className="text-sm text-muted-foreground">Everything still owed by vendors, oldest promise date first.</p>
        </div>
        <Button variant="outline" onClick={exportCsv}><Download className="h-4 w-4" /> Export CSV</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs text-muted-foreground flex items-center gap-1"><PackageSearch className="h-3.5 w-3.5" /> Open lines</div>
          <div className="text-2xl font-semibold">{filtered.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Units pending</div>
          <div className="text-2xl font-semibold">{pendingUnits}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Value pending</div>
          <div className="text-2xl font-semibold">{pendingValues.size ? [...pendingValues].map(([currency, value]) => formatMoney(value, currency)).join(" · ") : "—"}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground flex items-center gap-1"><AlarmClock className="h-3.5 w-3.5" /> Overdue lines</div>
          <div className={`text-2xl font-semibold ${overdueCount ? "text-destructive" : ""}`}>{overdueCount}</div>
        </Card>
      </div>

      <Tabs defaultValue="pending">
        <TabsList>
          <TabsTrigger value="pending">Pending ({filtered.length})</TabsTrigger>
          <TabsTrigger value="rejections">Rejections ({rejections.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Search part, PO or vendor" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select value={windowFilter} onValueChange={setWindowFilter}>
 <SelectTrigger aria-label="Delivery window" className="w-52"><SelectValue/></SelectTrigger>
 <SelectContent><SelectItem value="all">All delivery dates</SelectItem><SelectItem value="due">Today + next 2 days</SelectItem>
 <SelectItem value="late">Overdue</SelectItem><SelectItem value="missing">Missing date</SelectItem></SelectContent></Select>
 <Select value={vendor} onValueChange={setVendor}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All vendors</SelectItem>
                {vendors.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Part</TableHead>
                  <TableHead>Purchase order</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead className="text-right">Ordered</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="text-right">Pending</TableHead>
                  <TableHead>Expected</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(ordersQuery.isPending || ordersQuery.isError || filtered.length === 0) && (
                  <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">{ordersQuery.isPending ? "Loading purchase orders…" : ordersQuery.isError ? <><span role="alert">Purchase orders could not be loaded.</span> <Button variant="link" onClick={() => void ordersQuery.refetch()}>Retry</Button></> : lines.length ? "No pending lines match your filters." : "No outstanding purchase order lines."}</TableCell></TableRow>
                )}
                {ordersQuery.isSuccess && filtered.map((l) => (
                  <TableRow key={l.item.id} className={l.overdue ? "bg-destructive/5" : undefined}>
                    <TableCell>
                      <div className="font-medium">{l.item.mpn}</div>
                      <div className="text-xs text-muted-foreground">{l.item.description ?? l.item.component?.name ?? ""}</div>
                    </TableCell>
                    <TableCell><Link to="/procurement/orders" search={{order:l.po.id}} className="text-primary underline">{l.po.po_number}</Link></TableCell>
                    <TableCell>{l.po.vendor?.name ?? "—"}</TableCell>
                    <TableCell className="text-right">{l.item.quantity_ordered}</TableCell>
                    <TableCell className="text-right">
                      {l.item.quantity_received}
                      {l.item.quantity_rejected > 0 && <span className="text-destructive text-xs"> · {l.item.quantity_rejected} rejected</span>}
                    </TableCell>
                    <TableCell className="text-right font-medium">{l.pending}</TableCell>
                    <TableCell>
                      {l.po.expected_delivery_date ?? "—"}
                      {l.days===null?<Badge variant="outline">Date needed</Badge>:l.days<=2?<Badge className="ml-2" variant={l.overdue?"destructive":"secondary"}>{l.overdue?(-l.days)+"d overdue":l.days===0?"Due today":"Due in "+l.days+"d"}</Badge>:null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="rejections">
          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Part</TableHead>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Purchase order</TableHead>
                  <TableHead className="text-right">Rejected</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(grnsQuery.isPending || grnsQuery.isError || rejections.length === 0) && (
                  <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">{grnsQuery.isPending ? "Loading goods receipts…" : grnsQuery.isError ? <><span role="alert">Goods receipts could not be loaded.</span> <Button variant="link" onClick={() => void grnsQuery.refetch()}>Retry</Button></> : "No rejected goods recorded."}</TableCell></TableRow>
                )}
                {grnsQuery.isSuccess && rejections.map(({ grn, item }) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.component?.part_number ?? item.component?.name ?? "—"}</TableCell>
                    <TableCell><Link className="text-primary hover:underline" to="/procurement/inward" search={{ grn: grn.id, order: undefined }}>{grn.grn_number}</Link></TableCell>
                    <TableCell>
                      {grn.po_id && grn.po?.po_number ? (
                        <Link className="text-primary hover:underline" to="/procurement/orders" search={{ order: grn.po_id }}>
                          {grn.po.po_number}
                        </Link>
                      ) : "—"}
                    </TableCell>
                    <TableCell className="text-right text-destructive font-medium">{item.quantity_rejected}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1"><ShieldAlert className="h-3.5 w-3.5 text-destructive" />{item.rejection_reason ?? "—"}</div>
                      {item.rejection_note && <div className="text-xs text-muted-foreground">{item.rejection_note}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
