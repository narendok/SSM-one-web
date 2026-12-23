import { matchesOrderQueue } from "@/lib/purchase-queues";
import {DeliveryOwner} from "@/components/procurement/DeliveryOwner";
import {useAuth} from "@/hooks/useAuth";
import { z } from "zod";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, ShoppingCart, PackageCheck, Banknote, AlarmClock, ReceiptText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CreatePODialog, type PoDraftLine } from "@/components/procurement/CreatePODialog";
import { PODetailView } from "@/components/procurement/PODetailView";
import { CreateGRNDialog } from "@/components/procurement/CreateGRNDialog";
import { fetchGrns } from "@/lib/procurement";
import {
  fetchPurchaseOrders,
  purchaseDay,
  formatMoney,
  isOverdue,
  PO_STATUSES,
  poPendingQty,
  statusLabel,
  statusVariant,
  type PurchaseOrder,
} from "@/lib/procurement";

export const Route = createFileRoute("/_authenticated/procurement/orders")({
  validateSearch: (search: Record<string, unknown>): {order:string|undefined;queue?:"open"|"receiving"} => ({ queue:z.enum(["open","receiving"]).optional().catch(undefined).parse(search.queue),
    order: z.string().uuid().optional().catch(undefined).parse(search.order),
  }),
  component: () => <PermissionGate permission="procurement.view"><OrdersPage /></PermissionGate>,
  head: () => ({
    meta: [
      { title: "Purchase orders — PartsBench procurement" },
      { name: "description", content: "Raise purchase orders from stock shortages, track open and overdue deliveries, and print vendor-ready POs." },
      { property: "og:title", content: "Purchase orders — PartsBench procurement" },
      { property: "og:description", content: "Create, send and track component purchase orders with GST totals in Indian rupees." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function OrdersPage(){const {user}=useAuth();return user?<Register key={user.id} actor={user.id}/>:null}
function Register({actor}:{actor:string}){
 const {data:today=purchaseDay()}=useQuery({queryKey:["purchase-calendar"],queryFn:async()=>purchaseDay(),refetchInterval:60000});
  const { order, queue } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [q, setQ] = useState("");
  const [localStatus, setStatus] = useState("all"); const status = queue ?? localStatus;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [creating, setCreating] = useState(false);
  const [prefill, setPrefill] = useState<PoDraftLine[] | undefined>(undefined);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<{ id: string; number: string } | null>(null);
  const { data: savedOrderReceipts = [] } = useQuery({
    queryKey: ["grns", "purchase-order-history", order ?? null,actor],
    queryFn: () => (order ? fetchGrns(undefined, order) : Promise.resolve([])),
    enabled: Boolean(order),
  });
  const [grnFor, setGrnFor] = useState<string | null>(null);

  const { data: orders = [], isLoading, isError, refetch } = useQuery({ queryKey: ["purchase_orders", actor], queryFn: fetchPurchaseOrders,refetchInterval:300000 });

  const stats = useMemo(() => {
    const open = orders.filter((o) => matchesOrderQueue(o.status,"open"));
    const pendingInward = orders.filter((o) => matchesOrderQueue(o.status,"receiving"));
    const values = new Map<string, number>();
    for (const order of open) {
      values.set(order.currency, (values.get(order.currency) ?? 0) + Number(order.total_amount ?? 0));
    }
    const value = Array.from(values).sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => formatMoney(amount, currency)).join(" · ");
    const overdue = orders.filter(isOverdue);
    return { open: open.length, pendingInward: pendingInward.length, value, overdue: overdue.length };
  }, [orders,today]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orders.filter((o) => {
      if (!matchesOrderQueue(o.status,status)) return false;
      if (pendingOnly && poPendingQty(o) <= 0) return false;
      if (s && !(o.po_number.toLowerCase().includes(s) || (o.vendor?.name ?? "").toLowerCase().includes(s))) return false;
      const d = o.created_at.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });
  }, [orders, q, status, from, to, pendingOnly]);

  const detail = useMemo(() => orders.find((o) => o.id === (detailId ?? order)) ?? null, [orders, detailId, order]);

  return (
    <div className="space-y-4 p-4 md:p-6">
      {savedReceipt && (
        <p role="status" className="text-sm">
          {savedReceipt.number} posted.{" "}
          <Link className="text-primary underline" to="/procurement/inward" search={{ grn: savedReceipt.id, order: undefined }}>
            Open saved receipt
          </Link>
        </p>
      )}
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold flex-1">Purchase orders</h1>
        <Button onClick={() => { setPrefill(undefined); setCreating(true); }}>
          <Plus className="h-4 w-4" /> Create purchase order
        </Button>
      </div>

      {order && !isLoading && !isError && !detail && <p role="status">The linked purchase order is unavailable.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={<ShoppingCart className="h-4 w-4" />} label="Open POs" value={isLoading || isError ? "—" : String(stats.open)} />
        <StatCard icon={<PackageCheck className="h-4 w-4" />} label="Pending inwarding" value={isLoading || isError ? "—" : String(stats.pendingInward)} />
        <StatCard icon={<Banknote className="h-4 w-4" />} label="Open PO value" value={isLoading || isError ? "—" : (stats.value || "—")} />
        <StatCard icon={<AlarmClock className="h-4 w-4" />} label="Overdue deliveries" value={isLoading || isError ? "—" : String(stats.overdue)} danger={!isError && stats.overdue > 0} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search PO number or vendor…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={status} onValueChange={v => { setStatus(v); if(queue) void navigate({search:{order},replace:true}); }}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem><SelectItem value="open">Open orders</SelectItem><SelectItem value="receiving">Awaiting receipt</SelectItem>
            {PO_STATUSES.map((s) => <SelectItem key={s} value={s}>{statusLabel(s)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        <Button variant={pendingOnly ? "default" : "outline"} onClick={() => setPendingOnly((v) => !v)}>
          Has pending items
        </Button>
      </div>

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PO number</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Lines</TableHead>
              <TableHead className="text-right">Pending units</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Expected</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">Purchase orders could not be loaded. <Button variant="link" onClick={() => void refetch()}>Retry</Button></TableCell></TableRow>}
            {isLoading && <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Loading…</TableCell></TableRow>}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">No purchase orders match these filters</TableCell></TableRow>
            )}
            {rows.map((o) => (
              <TableRow key={o.id} className="cursor-pointer" onClick={() => setDetailId(o.id)}>
                <TableCell className="font-medium">
                  {o.po_number}
                  <Link className="block text-xs text-primary hover:underline" to="/procurement/inward" search={{ order: o.id, grn: undefined }}>
                    View goods receipts
                  </Link>
                  <PermissionGate permission="finance.view">
                    <Link className="block text-xs text-primary hover:underline" to="/finance/payment-plans" search={{ order: o.id, status: undefined }}>
                      View payment milestones
                    </Link>
                  </PermissionGate>
                </TableCell>
                <TableCell>{o.vendor?.name ?? "—"}</TableCell>
                <TableCell><Badge variant={statusVariant(o.status)}>{statusLabel(o.status)}</Badge></TableCell>
                <TableCell className="text-right">{o.items?.length ?? 0}</TableCell>
                <TableCell className="text-right">{poPendingQty(o) || "—"}</TableCell>
                <TableCell className="text-right">{formatMoney(o.total_amount, o.currency)}</TableCell>
                <TableCell className={isOverdue(o) ? "text-destructive font-medium" : ""}>{o.expected_delivery_date ?? "—"}{["SENT","DRAFT","PARTIALLY_RECEIVED"].includes(o.status)&&<PermissionGate permission="procurement.edit"><DeliveryOwner id={o.id} actor={actor} number={o.po_number}/></PermissionGate>}</TableCell>
                <TableCell className="text-muted-foreground">{new Date(o.created_at).toLocaleDateString("en-IN")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <CreatePODialog open={creating} onOpenChange={setCreating} prefill={prefill} />
      <PODetailView
        po={detail}
        onOpenChange={(v) => {
          if (v) return;
          setDetailId(null);
          if (order) void navigate({ search: { order: undefined, queue }, replace: true });
        }}
        onReceive={(po) => { setDetailId(null); if (order) void navigate({ search: { order: undefined, queue }, replace: true }); setGrnFor(po.id); }}
      />
      <CreateGRNDialog
        open={!!grnFor}
        onOpenChange={(open) => !open && setGrnFor(null)}
        poId={grnFor}
        onCreated={setSavedReceipt}
      />
    </div>
  );
}

function StatCard({ icon, label, value, danger }: { icon: React.ReactNode; label: string; value: string; danger?: boolean }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-muted-foreground text-sm">{icon}<span>{label}</span></div>
      <div className={`mt-1 text-2xl font-semibold ${danger ? "text-destructive" : ""}`}>{value}</div>
    </Card>
  );
}
