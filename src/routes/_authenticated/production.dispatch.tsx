import { completeDispatchUnits } from "@/lib/dispatch-units";
import { readInventoryPages } from "@/lib/assignment-pages";
import { dispatchReadback, type DispatchReceipt } from "@/lib/dispatch-readback";
import { useAuth } from "@/hooks/useAuth";
import { productionCustomerLabel, productionCustomerOptions } from "@/lib/production-customers";
import { useState } from "react";
import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, Send, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createPhase7Dispatch } from "@/lib/production.functions";
import { PermissionGate, usePermission } from "@/components/PermissionGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
export const Route = createFileRoute("/_authenticated/production/dispatch")({
  validateSearch: (search: Record<string, unknown>) => ({
    shipment: z.string().uuid().optional().catch(undefined).parse(search.shipment),
  }),
  component: () => (
    <PermissionGate permission="production.view">
      <DispatchPage />
    </PermissionGate>
  ),
  head: () => ({
    meta: [
      { title: "Production dispatch — SSM One" },
      { name: "description", content: "Controlled dispatch of released finished goods." },
      { property: "og:title", content: "Production dispatch — SSM One" },
      {
        property: "og:description",
        content: "Create traceable dispatches from approved, packaged production units.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
const sb = supabase;
function DispatchPage() {
  const { user } = useAuth();

  const canApprove = usePermission("production.approve");
  const { shipment } = Route.useSearch();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<(DispatchReceipt & { actor: string }) | null>(null);
  const receipt = saved && saved.actor === user?.id && !shipment ? saved : null;
  const savedDispatchId = receipt?.id;
  const [search, setSearch] = useState("");
  const serviceView = usePermission("customer_service.view");
  const serviceEdit = usePermission("customer_service.edit");
  const {
    data: dispatches = [],
    isFetching,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["production_dispatches", user?.id, shipment ?? "all"],
    enabled: Boolean(user),
    queryFn: async () => {
      return readInventoryPages(async (start, end) => {
        let query = sb
          .from("production_dispatches")
          .select(
            "*, customer:customers(id,legal_name,display_name,customer_code), unit_count:production_dispatch_units(count),units:production_dispatch_units(production_unit_id,unit:production_units(serial_number))",
            { count: "exact" },
          )
          .order("created_at", { ascending: false })
          .order("id");
        if (shipment) query = query.eq("id", shipment);
        const { data, count, error } = await query.range(start, end);
        if (error) throw error;
        return { data: data && await completeDispatchUnits(data, false), count };
      });
    },
  });
  const term = shipment ? "" : search.trim().toLowerCase();
  const visible = dispatches.filter(
    (item) =>
      !term ||
      [
        item.dispatch_number,
        item.tracking_reference,
        item.carrier_name,
        item.customer?.legal_name,
        item.customer?.customer_code,
        item.customer?.display_name,
        ...(item.units ?? []).map((line) => line.unit?.serial_number),
      ].some((value) => value?.toLowerCase().includes(term)),
  );
  const savedDispatch = dispatches.find((item) => item.id === savedDispatchId);
  const check = receipt ? dispatchReadback(receipt, isError ? undefined : savedDispatch) : null;
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Production dispatch</h1>
          <p className="text-sm text-muted-foreground">
            Dispatch only packaged units with an approved finished-goods release.
          </p>
        </div>
        {!shipment && (
          <PermissionGate permission="production.approve">
            <Button onClick={() => setOpen(true)}>
              <Send />
              Create dispatch
            </Button>
          </PermissionGate>
        )}
      </div>
      {shipment && (
        <Button asChild variant="link" className="px-0">
          <Link to="/production/dispatch" search={{ shipment: undefined }}>
            Show all dispatches
          </Link>
        </Button>
      )}
      {!shipment && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric
            icon={<Truck />}
            label="Dispatched"
            value={
              isPending || isError
                ? null
                : dispatches.filter((item) => item.status === "DISPATCHED").length
            }
          />
          <Metric
            icon={<Package />}
            label="Drafts"
            value={
              isPending || isError
                ? null
                : dispatches.filter((item) => item.status === "DRAFT").length
            }
          />
          <Metric
            icon={<Send />}
            label="Units shipped"
            value={
              isPending || isError
                ? null
                : dispatches
                    .filter((item) => item.status === "DISPATCHED")
                    .reduce((sum, item) => sum + (item.units?.length ?? 0), 0)
            }
          />
        </div>
      )}
      {!shipment && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            className="max-w-md"
            aria-label="Search production dispatches"
            placeholder="Dispatch, customer, carrier, tracking or serial"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {term && (
            <span role="status" className="text-sm text-muted-foreground">
              {visible.length} of {dispatches.length} dispatches
            </span>
          )}
        </div>
      )}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dispatch</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Carrier</TableHead>
              <TableHead>Tracking</TableHead>
              <TableHead>Dispatched (UTC)</TableHead>
              <TableHead>Units</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Service</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending || isError ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {isPending ? (
                    "Loading dispatches…"
                  ) : (
                    <>
                      Dispatches could not be loaded.{" "}
                      <Button variant="link" onClick={() => void refetch()}>
                        Retry
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {shipment
                    ? "This production dispatch is unavailable."
                    : term
                      ? "No matching dispatches."
                      : "No production dispatches yet."}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((item) => {
                const ready =
                  item.status === "DISPATCHED" &&
                  (item.id !== savedDispatchId || check === "confirmed");
                return (
                  <TableRow
                    key={item.id}
                    className={item.id === savedDispatchId ? "bg-primary/5" : undefined}
                  >
                    <TableCell className="font-medium">{item.dispatch_number}</TableCell>
                    <TableCell>
                      {productionCustomerLabel(item.customer, item.customer_id)}
                    </TableCell>
                    <TableCell>{item.carrier_name ?? "—"}</TableCell>
                    <TableCell>{item.tracking_reference ?? "—"}</TableCell>
                    <TableCell>{item.dispatched_at?.slice(0, 10) ?? "—"}</TableCell>
                    <TableCell>
                      <div className="flex max-h-40 flex-col items-start gap-1 overflow-auto">
                        {item.units?.length
                          ? item.units.map((line) => {
                              const serial = line.unit?.serial_number;
                              const label =
                                serial && term && serial.toLowerCase().includes(term) ? (
                                  <mark>{serial}</mark>
                                ) : (
                                  serial || "Serial unavailable"
                                );
                              return ready && serial && serviceView && serviceEdit ? (
                                <Link
                                  key={line.production_unit_id}
                                  to="/customer-service"
                                  search={{ dispatch: item.id, unit: line.production_unit_id }}
                                  aria-label={"Register complaint for " + serial}
                                  title="Register complaint for this unit"
                                  className="text-primary underline underline-offset-4"
                                >
                                  {label}
                                </Link>
                              ) : (
                                <span key={line.production_unit_id}>{label}</span>
                              );
                            })
                          : "—"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge>{item.status}</Badge>
                    </TableCell>
                    <TableCell>
                      {ready && (
                        <PermissionGate permission="customer_service.view">
                          <Button asChild variant="link" size="sm">
                            <Link
                              to="/customer-service/complaints"
                              search={{ queue: "all", shipment: item.id }}
                            >
                              View complaints
                            </Link>
                          </Button>
                          <PermissionGate permission="customer_service.edit">
                            <Button asChild variant="link" size="sm">
                              <Link to="/customer-service" search={{ dispatch: item.id }}>
                                Register complaint
                              </Link>
                            </Button>
                          </PermissionGate>
                        </PermissionGate>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
      {receipt && (
        <div
          role={check === "mismatch" ? "alert" : "status"}
          className="rounded-md border p-3 text-sm"
        >
          <p>Dispatch {savedDispatch?.dispatch_number ?? receipt.id}</p>
          {check === "confirmed"
            ? "Customer, tracking and shipped units verified."
            : check === "pending"
              ? "Record matches. Waiting for dispatched status."
              : isFetching
                ? "Checking saved dispatch…"
                : check === "mismatch"
                  ? "Customer, tracking or shipped units differ. Review the dispatch before handoff. Do not submit again."
                  : "Saved record unavailable. Check the register before submitting another dispatch."}
          {check !== "confirmed" && (
            <Button variant="link" disabled={isFetching} onClick={() => void refetch()}>
              Refresh dispatch
            </Button>
          )}
        </div>
      )}
      {open && canApprove && !shipment && (
        <CreateDispatch
          key={user?.id}
          open={open}
          onClose={() => setOpen(false)}
          onSaved={(result) => {
            setSearch("");
            if (user) setSaved({ ...result, actor: user.id });
            void qc.invalidateQueries({ queryKey: ["production_dispatches"] });
            void qc.invalidateQueries({ queryKey: ["production_dispatch_candidates"] });
            void qc.invalidateQueries({ queryKey: ["complaint-dispatches"] });
            void qc.invalidateQueries({ queryKey: ["service-dispatch-handoffs"] });
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | null;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p>
    </Card>
  );
}
function CreateDispatch({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (result: DispatchReceipt) => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const {
    data: units = [],
    isPending: unitsPending,
    isFetching: checkingUnits,
    isError: unitsError,
    refetch: reloadUnits,
  } = useQuery({
    queryKey: ["production_dispatch_candidates", user?.id],
    queryFn: async () => {
      const packed = await readInventoryPages(async (start, end) => {
        const { data, count, error } = await sb
          .from("production_units")
          .select(
            "id,serial_number,work_order:work_orders(work_order_number),release:production_finished_goods_releases(status)",
            { count: "exact" },
          )
          .eq("unit_status", "PACKED")
          .order("id")
          .range(start, end);
        if (error) throw error;
        return { data, count };
      });
      const released = packed.filter((item) => item.release?.status === "RELEASED");
      const reasons = new Map<string, string>([
        ["READY", ""],
        ["MISSING_EOL", "Required EOL test missing"],
        ["CHECK_EOL", "EOL pass or independent approval required"],
        ["REVIEW_RELEASE", "Review finished goods release again"],
      ]);
      const decisions = new Map<string, string>();
      for (let start = 0; start < released.length; start += 100) {
        const ids = released.slice(start, start + 100).map((row) => row.id);
        const { data, error } = await sb.rpc("dispatch_eol_checks", { p_units: ids });
        if (error?.code === "PGRST202" && !start) {
          return released.map((row) => ({ ...row, reason: "", legacy: true }));
        }
        if (error || !Array.isArray(data)) throw new Error("Dispatch verification unavailable.");
        for (const check of data) {
          if (
            !ids.includes(check.unit_id) ||
            decisions.has(check.unit_id) ||
            !reasons.has(check.decision)
          )
            throw new Error("Unexpected dispatch verification result.");
          decisions.set(check.unit_id, reasons.get(check.decision)!);
        }
      }
      return released.map((row) => ({
        ...row,
        reason: decisions.get(row.id) ?? "Eligibility not verified",
        legacy: false,
      }));
    },
    enabled: Boolean(user && open),
  });
  const {
    data: customers = [],
    isError: customersError,
    isSuccess: customersReady,
    refetch: reloadCustomers,
  } = useQuery(productionCustomerOptions(user?.id, open));
  const eligibleUnitIds = selected.filter((id) =>
    units.some((unit) => unit.id === id && !unit.reason),
  );
  const mutation = useMutation({
    mutationFn: (submitted: Omit<DispatchReceipt, "id">) =>
      createPhase7Dispatch({
        data: {
          customerId: submitted.customerId,
          recipientName: recipient || null,
          carrierName: carrier || null,
          trackingReference: submitted.tracking,
          notes: notes || null,
          unitIds: submitted.unitIds,
        },
      }),
    onSuccess: (id, submitted) => {
      onSaved({ ...submitted, id });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  return (
    <Dialog open={open} onOpenChange={(value) => !value && !mutation.isPending && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Create dispatch</DialogTitle>
          <DialogDescription>
            Select packaged units with an approved finished-goods release.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>Customer</Label>
            <Select disabled={!customersReady} value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger>
                <SelectValue placeholder="Optional customer" />
              </SelectTrigger>
              <SelectContent>
                {customers.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {productionCustomerLabel(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {customersError && (
              <p role="alert" className="text-sm">
                Customers could not be loaded.{" "}
                <Button variant="link" onClick={() => void reloadCustomers()}>
                  Retry
                </Button>
              </p>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Recipient</Label>
              <Input value={recipient} onChange={(event) => setRecipient(event.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label>Carrier</Label>
              <Input value={carrier} onChange={(event) => setCarrier(event.target.value)} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Tracking reference</Label>
            <Input value={tracking} onChange={(event) => setTracking(event.target.value)} />
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label>Released units</Label>
              <Button
                variant="link"
                disabled={checkingUnits || mutation.isPending}
                onClick={() => void reloadUnits()}
              >
                Refresh eligibility
              </Button>
            </div>
            {units.some((row) => row.legacy) && (
              <p role="status" className="text-sm">
                Automatic EOL checks unavailable. Verify release evidence before dispatch.
              </p>
            )}
            {!checkingUnits && eligibleUnitIds.length !== selected.length && (
              <div role="alert">
                Some selected units are no longer eligible.
                <Button variant="link" onClick={() => setSelected(eligibleUnitIds)}>
                  Remove unavailable units
                </Button>
              </div>
            )}
            <div className="max-h-40 space-y-2 overflow-auto rounded-md border p-3">
              {unitsPending ? (
                <p role="status" className="text-sm">
                  Loading released units…
                </p>
              ) : unitsError ? (
                <p role="alert" className="text-sm">
                  Released units could not be loaded.{" "}
                  <Button variant="link" onClick={() => void reloadUnits()}>
                    Retry
                  </Button>
                </p>
              ) : units.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No packaged, released units are ready to dispatch.
                </p>
              ) : (
                units.map((unit) => (
                  <label key={unit.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      disabled={checkingUnits || mutation.isPending || Boolean(unit.reason)}
                      checked={selected.includes(unit.id)}
                      onCheckedChange={() => toggle(unit.id)}
                    />
                    {unit.serial_number}
                    {unit.reason && <span className="text-destructive">{unit.reason}</span>}
                    <span className="text-muted-foreground">
                      · {unit.work_order?.work_order_number}
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Dispatch notes</Label>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={
              !eligibleUnitIds.length ||
              eligibleUnitIds.length !== selected.length ||
              unitsError ||
              unitsPending ||
              checkingUnits ||
              (Boolean(customerId) &&
                (!customersReady || !customers.some((row) => row.id === customerId))) ||
              mutation.isPending
            }
            onClick={() =>
              mutation.mutate({
                customerId: customerId || null,
                tracking: tracking.trim() || null,
                unitIds: eligibleUnitIds,
              })
            }
          >
            Create dispatch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
