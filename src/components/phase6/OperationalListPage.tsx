import { readInventoryPages } from "@/lib/assignment-pages";
import { SupplierMetrics } from "./SupplierMetrics";
import { readMilestones } from "./readMilestones";
import { PaymentSummary, paymentBucket, usePaymentDay } from "./PaymentSummary";
import { MilestoneEvidence } from "./MilestoneEvidence";
import { SupplierResponse, supplierFollowUp } from "./SupplierResponse";
import { ScarPreview } from "./ScarPreview";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, Plus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { reviewPhase6Record, savePhase6Record } from "@/lib/phase6.functions";
import { useAuth } from "@/hooks/useAuth";
import { departmentDashboardKey } from "@/lib/department-dashboard";
import { PermissionGate } from "@/components/PermissionGate";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

const sb = supabase as any;
type ReviewType = "delivery_revision" | "rtv" | "payment_milestone";
export type OperationalConfig = {
  title: string;
  description: string;
  table:
    | "po_shipments"
    | "po_delivery_revisions"
    | "supplier_ncrs"
    | "rtv_records"
    | "payment_milestones";
  columns: { key: string; label: string }[];
  inputs: { key: string; label: string; type?: "text" | "date" | "number" | "textarea" }[];
  review?: {
    type: ReviewType;
    decisions: { value: string; label: string; tone?: "default" | "outline" | "destructive" }[];
  };
};
export function OperationalListPage({
  config,
  status,
  purchaseOrderId,
  receiptId,
  scheduleFilter,
  onStatusChange,
}: {
  config: OperationalConfig;
  status?: string;
  purchaseOrderId?: string;
  receiptId?: string;
  scheduleFilter?: { value: string; choose: (value: string) => void };
  onStatusChange?: (value: string) => void;
}) {
  const { user } = useAuth();
  return user ? (
    <OperationalRegister
      key={JSON.stringify([user.id, config.table, receiptId])}
      config={config}
      status={status}
      purchaseOrderId={purchaseOrderId}
      receiptId={receiptId}
      scheduleFilter={scheduleFilter}
      onStatusChange={onStatusChange}
      actorId={user.id}
    />
  ) : null;
}

function OperationalRegister({
  config,
  status,
  purchaseOrderId,
  receiptId,
  scheduleFilter,
  onStatusChange,
  actorId,
}: {
  config: OperationalConfig;
  status?: string;
  purchaseOrderId?: string;
  receiptId?: string;
  scheduleFilter?: { value: string; choose: (value: string) => void };
  onStatusChange?: (value: string) => void;
  actorId: string;
}) {
  const [open, setOpen] = useState(false);
  const [savedMilestoneId, setSavedMilestoneId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const {
    data = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: [config.table, actorId, status, purchaseOrderId, receiptId],
    queryFn: async ({signal}) => {
      if (config.table === "payment_milestones") {
        const data = await readMilestones(status,purchaseOrderId,signal);
        return data.map((record): Record<string, unknown> => ({
          ...record,
          purchase_order_number:
            record.purchase_order?.po_number ?? (record.po_id ? "Unavailable" : null),
          vendor_name: record.vendor?.name ?? (record.vendor_id ? "Unavailable" : null),
        }));
      }
      if (config.table === "supplier_ncrs") {
        const data = await readInventoryPages(async (from, to) => {
          let query = supabase.from("supplier_ncrs")
            .select("id,ncr_number,vendor_id,grn_id,inspection_id,issue_summary,status,response_due_date,created_at,updated_at,root_cause,corrective_action,verified_at,verified_by,receipt:goods_receipt_notes!supplier_ncrs_grn_id_fkey(grn_number)", { count: "exact" })
            .order("created_at", { ascending: false }).order("id");
          if (receiptId) query = query.eq("grn_id", receiptId);
          const { data, count, error } = await query.range(from, to).abortSignal(signal);
          if (error) throw error;
          return { data, count };
        });
        return (data ?? []).map((record): Record<string, unknown> => ({
          ...record,
          grn_number: record.receipt?.grn_number ?? (record.grn_id ? "Unavailable" : null),
        }));
      }
      const { data, error } = await sb
        .from(config.table)
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Record<string, unknown>[];
    },
  });
  const selected = isError ? undefined : data.find((record) => record.id === selectedId);
  const writePermission =
    config.table === "payment_milestones"
      ? "finance.edit"
      : config.table === "supplier_ncrs" || config.table === "rtv_records"
        ? "quality.edit"
        : "procurement.edit";
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [config.table] });
    if (config.table === "payment_milestones") {
      void queryClient.invalidateQueries({ queryKey: departmentDashboardKey("finance") });
    }
  };
  const [followUp, setFollowUp] = useState("");
  const isSupplier = config.table === "supplier_ncrs";
  const [, tick] = useState(0);
  const now = Date.now();
  useEffect(() => {
    if (!isSupplier) return;
    const timer = window.setInterval(() => tick(n => n + 1), 60000);
    return () => window.clearInterval(timer);
  }, [isSupplier]);
  const followCounts = new Map<string, number>();
  if (isSupplier) {
    for (const row of data) {
      const label = supplierFollowUp(row, now);
      followCounts.set(label, (followCounts.get(label) ?? 0) + 1);
    }
    if (followUp && !followCounts.has(followUp)) followCounts.set(followUp, 0);
  }
  const payments = config.table === "payment_milestones";
  const today = usePaymentDay(payments);
  const [localSchedule, setLocalSchedule] = useState("");
  const schedule = scheduleFilter?.value ?? localSchedule;
  const setSchedule = scheduleFilter?.choose ?? setLocalSchedule;
  useEffect(() => { setLocalSchedule(""); }, [purchaseOrderId, status]);
  const rows = payments && schedule ? data.filter(row => paymentBucket(row,today) === schedule)
    : isSupplier && followUp ? data.filter(row => supplierFollowUp(row, now) === followUp) : data;
  const colSpan = Number(isSupplier) + config.columns.length + (config.review ? 1 : 0);
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <h1 className="text-xl font-semibold">{config.title}</h1>
          <p className="text-sm text-muted-foreground">{config.description}</p>
        </div>
        <PermissionGate permission={writePermission}>
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> New record
          </Button>
        </PermissionGate>
      </div>
      {savedMilestoneId && status && !data.some((record) => record.id === savedMilestoneId) && onStatusChange && (
        <p role="status" className="text-sm text-muted-foreground">
          Milestone saved. <Button variant="link" onClick={() => onStatusChange("")}>Show all statuses</Button>
        </p>
      )}
      {config.table === "payment_milestones" && onStatusChange && (
        <div className="max-w-xs space-y-1">
          <Label htmlFor="milestone-status">Milestone status</Label>
          <Select
            value={status || "all"}
            onValueChange={(value) => onStatusChange(value === "all" ? "" : value)}
          >
            <SelectTrigger id="milestone-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="BLOCKED">Blocked</SelectItem>
              <SelectItem value="PAID">Paid</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {payments && !isError && !isLoading && <PaymentSummary rows={data} today={today} selected={schedule} choose={setSchedule} />}
      {isSupplier && !isError && !isLoading && (
        <div className="space-y-2">
          {!receiptId && import.meta.env.VITE_SUPPLIER_RESPONSE_ENABLED === "true" && <SupplierMetrics actorId={actorId} />}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Supplier response deadlines (UTC)">
            {Object.entries({
              "Due today": "Awaiting response · due today",
              "Past due": "Past due · incomplete response",
              "QA verification": "Awaiting QA verification",
              "Check evidence": "Check verification evidence",
            }).map(([title, label]) => (
              <Button key={label} size="sm" variant={followUp === label ? "default" : "outline"}
                aria-pressed={followUp === label} onClick={() => setFollowUp(followUp === label ? "" : label)}>
                {title} ({followCounts.get(label) ?? 0})
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Response deadlines use UTC. Select the same filter again to clear it.</p>
          <Label htmlFor="supplier-followup">Supplier follow-up</Label>
          <select id="supplier-followup" className="block rounded-md border bg-background p-2 text-sm"
            value={followUp} onChange={event => setFollowUp(event.target.value)}>
            <option value="">All NCRs ({data.length})</option>
            {Array.from(followCounts).map(([label, count]) =>
              <option key={label} value={label}>{label} ({count})</option>)}
          </select>
          <p className="text-xs text-muted-foreground">Due dates use UTC. Review incomplete responses with Purchase and QA after seven days from NCR creation. Confirm supplier contact and containment before escalating.</p>
        </div>
      )}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {config.columns.map((column) => (
                <TableHead key={column.key}>{column.label}</TableHead>
              ))}
              {isSupplier && <TableHead>Response and verification</TableHead>}
              {config.review && <TableHead>Decision</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">
                  Records could not be loaded.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="py-10 text-center">
                  Loading…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colSpan} className="py-10 text-center text-muted-foreground">
                  {payments && schedule ? "No matching milestones" : isSupplier && followUp ? "No matching NCRs" : "No records yet"}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((record) => (
                <TableRow key={String(record.id)} className={record.id === savedMilestoneId ? "bg-primary/5" : undefined}>
                  {config.columns.map((column) => (
                    <TableCell key={column.key}>
                      {column.key === "purchase_order_number" && typeof record.po_id === "string" &&
                        typeof record.purchase_order_number === "string" && record.purchase_order_number !== "Unavailable"
                        ? <PermissionGate permission="procurement.view" fallback={record.purchase_order_number}>
                          <Link className="text-primary hover:underline" to="/procurement/orders" search={{ order: record.po_id }}>{record.purchase_order_number}</Link>
                        </PermissionGate>
                        : column.key === "grn_number" && typeof record.grn_id === "string" &&
                          typeof record.grn_number === "string" && record.grn_number !== "Unavailable"
                          ? <PermissionGate permission="procurement.view" fallback={record.grn_number}>
                            <Link className="text-primary hover:underline" to="/procurement/inward" search={{ grn: record.grn_id, order: undefined }}>{record.grn_number}</Link>
                          </PermissionGate>
                          : column.key === "inspection_id" && typeof record.inspection_id === "string"
                            ? <PermissionGate permission="quality.view">
                              <Link className="text-primary hover:underline" to="/quality/incoming" search={{
                                grn: typeof record.grn_id === "string" ? record.grn_id : undefined,
                                inspection: record.inspection_id,
                              }}>View inspection</Link>
                            </PermissionGate>
                            : String(record[column.key] ?? "—").replaceAll("_", " ")}
                      {config.table === "supplier_ncrs" && column.key === "ncr_number" &&
                        typeof record.id === "string" && typeof record.grn_id === "string" &&
                        typeof record.vendor_id === "string" && typeof record.inspection_id === "string" &&
                        <PermissionGate permission="quality.view"><PermissionGate permission="procurement.view">
                          <ScarPreview actorId={actorId} id={record.id} grn={record.grn_id}
                            vendor={record.vendor_id} inspection={record.inspection_id} />
                        </PermissionGate></PermissionGate>}
                    </TableCell>
                  ))}
                  {isSupplier && <TableCell><SupplierResponse actorId={actorId} row={record} label={supplierFollowUp(record, now)} /></TableCell>}
                  {config.review && (
                    <TableCell>
                      {config.table === "payment_milestones" && typeof record.id === "string" &&
                        <PermissionGate permission="finance.view"><MilestoneEvidence actor={actorId} id={record.id} /></PermissionGate>}
                      <PermissionGate permission={writePermission}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedId(String(record.id))}
                          disabled={Boolean(
                            record.status &&
                            ["REJECTED", "CLOSED", "CANCELLED", "PAID"].includes(
                              String(record.status),
                            ),
                          )}
                        >
                          Decide
                        </Button>
                      </PermissionGate>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
      <PermissionGate permission={writePermission}>
        {open && <OperationalDialog key={purchaseOrderId ?? "all"} initialPurchaseOrderId={purchaseOrderId}
          actorId={actorId}
          config={config}
          open={open}
          onOpenChange={setOpen}
          onSaved={(id) => {
            if (config.table === "payment_milestones") { setSchedule(""); setSavedMilestoneId(id); }
            refresh();
          }}
        />}
        {config.review && selected && (
          <ReviewDialog
            key={String(selected.id)}
            config={config}
            record={selected}
            onOpenChange={(value) => !value && setSelectedId(null)}
            onSaved={refresh}
            refreshing={isFetching}
          />
        )}
      </PermissionGate>
    </div>
  );
}
function OperationalDialog({
  actorId,
  initialPurchaseOrderId,
  config,
  open,
  onOpenChange,
  onSaved,
}: {
  actorId: string;
  initialPurchaseOrderId?: string;
  config: OperationalConfig;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onSaved: (id: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>((): Record<string, string> => initialPurchaseOrderId ? { po_id: initialPurchaseOrderId } : {});
  const posting = useRef(false);
  const paymentMilestone = config.table === "payment_milestones";
  const orders = useQuery({
    queryKey: ["payment-milestone-purchase-orders", actorId, initialPurchaseOrderId ?? null],
    enabled: open && paymentMilestone,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("id,po_number,vendor_id,currency,expected_delivery_date,notes,approved_at")
        .neq("status", "CANCELLED")
        .order("po_number");
      if (error) throw error;
      return data ?? [];
    },
  });
  const vendors = useQuery({
    queryKey: ["payment-milestone-vendors", actorId],
    enabled: open && paymentMilestone && !values.po_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("vendors").select("id,name")
        .eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const selectedOrder = orders.data?.find((order) => order.id === values.po_id);
  const mutation = useMutation({
    mutationFn: () =>
      savePhase6Record({
        data: {
          table: config.table,
          payload: Object.fromEntries(
            config.inputs.map((input) => [
              input.key,
              input.type === "number" ? Number(values[input.key] || 0) : values[input.key] || null,
            ]),
          ),
        },
      }),
    onSuccess: (record) => {
      toast.success("Record saved");
      setValues({});
      onSaved(record.id);
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
    onSettled: () => { posting.current = false; },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!posting.current) onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New {config.title.toLowerCase().replace(/s$/, "")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          {config.inputs.map((input) => (
            <div className="grid gap-2" key={input.key}>
              <Label htmlFor={`operational-${input.key}`}>{input.label}</Label>
              {paymentMilestone && input.key === "vendor_id" && !values.po_id ? (
                <>
                  <select id="operational-vendor_id" className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={values.vendor_id ?? ""} disabled={!vendors.isSuccess || mutation.isPending}
                    onChange={(event) => setValues((current) => ({ ...current, vendor_id: event.target.value, amount: "", due_date: "" }))}>
                    <option value="">Select a vendor</option>
                    {vendors.data?.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
                  </select>
                  {vendors.isPending && <p role="status">Loading vendors…</p>}
                  {vendors.isError && <p role="alert">Vendors could not be loaded. <Button variant="link" onClick={() => void vendors.refetch()}>Retry vendors</Button></p>}
                  {vendors.isSuccess && vendors.data.length === 0 && <p>No active vendors are available.</p>}
                </>
              ) : paymentMilestone && input.key === "po_id" ? (
                <>
                  <Select
                    value={values.po_id || "none"}
                    onValueChange={(id) => {
                      const order = orders.data?.find((item) => item.id === id);
                      setValues((current) => ({
                        ...current,
                        po_id: order?.id ?? "",
                        vendor_id: order?.vendor_id ?? "",
                        amount: "",
                        due_date: "",
                      }));
                    }}
                  >
                    <SelectTrigger
                      id="operational-po_id"
                      disabled={Boolean(initialPurchaseOrderId) || orders.isPending || orders.isError || mutation.isPending}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No purchase order</SelectItem>
                      {orders.data?.map((order) => (
                        <SelectItem key={order.id} value={order.id}>
                          {order.po_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedOrder && (
                    <div className="text-sm text-muted-foreground">
                      <p>PO currency: {selectedOrder.currency}</p>
                      <p>
                        Expected delivery: {selectedOrder.expected_delivery_date ?? "Unspecified"}
                      </p>
                      {selectedOrder.notes?.trim() ? (
                        <details>
                          <summary>{selectedOrder.approved_at ? "Approved PO notes and terms" : "PO notes and terms · approval pending"}</summary>
                          <p className="whitespace-pre-wrap break-words">{selectedOrder.notes}</p>
                        </details>
                      ) : <p>No payment terms are recorded in the PO notes.</p>}
                      <p>Enter the payment due date from the applicable terms.</p>
                    </div>
                  )}
                  {initialPurchaseOrderId && orders.isSuccess && !selectedOrder && <p role="alert">This purchase order is unavailable for new milestones.</p>}
                  {orders.isPending && (
                    <p className="text-sm text-muted-foreground">Loading purchase orders…</p>
                  )}
                  {orders.isError && (
                    <p className="text-sm text-muted-foreground">
                      Purchase orders could not be loaded.{" "}
                      <Button variant="link" onClick={() => void orders.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                </>
              ) : input.type === "textarea" ? (
                <Textarea
                  id={`operational-${input.key}`}
                  value={paymentMilestone && input.key === "vendor_id" && values.po_id ? selectedOrder?.vendor_id ?? "" : values[input.key] ?? ""}
                  onChange={(event) => setValues({ ...values, [input.key]: event.target.value })}
                />
              ) : (
                <Input
                  id={`operational-${input.key}`}
                  readOnly={paymentMilestone && input.key === "vendor_id" && Boolean(values.po_id)}
                  type={input.type ?? "text"}
                  value={paymentMilestone && input.key === "vendor_id" && values.po_id ? selectedOrder?.vendor_id ?? "" : values[input.key] ?? ""}
                  onChange={(event) => setValues({ ...values, [input.key]: event.target.value })}
                />
              )}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => { if (!posting.current) onOpenChange(false); }}>
            Cancel
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              (paymentMilestone && (!values.milestone_type?.trim() || !Number.isFinite(Number(values.amount)) || Number(values.amount) <= 0)) ||
              (paymentMilestone && (values.po_id ? !orders.isSuccess || !selectedOrder : !vendors.isSuccess || !vendors.data?.some((vendor) => vendor.id === values.vendor_id)))
            }
            onClick={() => {
              if (posting.current) return;
              posting.current = true;
              mutation.mutate();
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function ReviewDialog({
  config,
  record,
  onOpenChange,
  onSaved,
  refreshing,
}: {
  config: OperationalConfig;
  record: Record<string, unknown> | null;
  onOpenChange: (value: boolean) => void;
  onSaved: () => void;
  refreshing: boolean;
}) {
  const [notes, setNotes] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const approved = record?.status === "APPROVED" && !!record.approved_by && typeof record.approved_at === "string" && Number.isFinite(Date.parse(record.approved_at));
  const mutation = useMutation({
    mutationFn: (decision: string) =>
      reviewPhase6Record({
        data: {
          recordType: config.review?.type ?? "payment_milestone",
          recordId: String(record?.id),
          decision,
          notes: notes || null,
          ...(decision === "PAID" ? {paymentReference: paymentReference.trim()} : {}),
        },
      }),
    onSuccess: () => {
      toast.success("Decision recorded");
      setNotes("");
      setPaymentReference("");
      onSaved();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      onSaved();
      toast.error(error.message);
    },
  });
  if (!config.review) return null;
  return (
    <Dialog open={Boolean(record)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record decision</DialogTitle>
          <DialogDescription>
            {config.title} · {String(record?.status ?? "Status unavailable")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {config.review.type === "payment_milestone" && approved && (
            <label className="grid gap-1">UTR or payment reference (required to mark paid)
              <input className="rounded-md border bg-background p-2" maxLength={120} value={paymentReference}
                onChange={event => setPaymentReference(event.target.value)} disabled={mutation.isPending} />
            </label>
          )}
          <Label>Decision notes</Label>
          {config.review.type === "payment_milestone" && !approved && (
            <p className="text-sm text-muted-foreground">
              Marking paid requires approval with a recorded approver and date.
            </p>
          )}
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Reason, exception, or follow-up"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {config.review.decisions.map((decision) => (
            <Button
              key={decision.value}
              variant={decision.tone ?? "default"}
              disabled={
                mutation.isPending || refreshing ||
                (config.review?.type === "payment_milestone" &&
                  decision.value === "PAID" &&
                  (!approved || !paymentReference.trim()))
              }
              onClick={() => mutation.mutate(decision.value)}
            >
              {decision.value === "APPROVED" ||
              decision.value === "ACCEPTED" ||
              decision.value === "AUTHORIZED" ? (
                <Check className="h-4 w-4" />
              ) : decision.tone === "destructive" ? (
                <X className="h-4 w-4" />
              ) : (
                <CircleAlert className="h-4 w-4" />
              )}
              {decision.label}
            </Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
