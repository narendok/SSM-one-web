import { productionCustomerLabel } from "@/lib/production-customers";
import { warrantyEnd } from "@/lib/warranty-end";
import { ShippedBuild, BuildDetails, useShippedBuild } from "./ShippedBuild";
import { readInventoryPages } from "@/lib/assignment-pages";
import { complaintDay, noRecordedResponse, complaintQueues, type ComplaintQueue, activeComplaintStates, type ActiveComplaintState, type ComplaintAction } from "@/lib/service-complaint";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  advanceCustomerReturn,
  recordCustomerReturnShipment,
  readCustomerReturnShipment,
  recordWarrantyEligibility,
  savePhase9Record,
  takeServiceComplaint,
  advanceServiceComplaint,
} from "@/lib/phase9.functions";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { phase9WritePermissions, type Phase9Table } from "@/lib/phase9-permissions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
const sb = supabase as any;
type InputConfig = {
  key: string;
  label: string;
  type?: "text" | "date" | "number" | "textarea";
  options?: { value: string; label: string }[];
  required?: boolean;
};
export type Phase9Config = {
  eyebrow: string;
  title: string;
  description: string;
  table: Phase9Table;
  columns: { key: string; label: string }[];
  inputs: InputConfig[];
  createLabel?: string;
};
// Rebuild the filtered query per page so a server row cap cannot hide older service links.
function serviceRows<T extends { id: string }>(query: () => {
  range(from: number, to: number): PromiseLike<{
    data: T[] | null; count: number | null; error: unknown;
  }>;
}) {
  return readInventoryPages<T>(async (start, end) => {
    const { data, count, error } = await query().range(start, end);
    if (error) throw error;
    return { data, count };
  });
}

function complaintShipment(complaint: {
  dispatch_id: string | null;
  production_unit_id: string | null;
  dispatch: {
    dispatch_number: string;
    dispatched_at: string | null;
    status: string;
    customer_id: string | null;
    customer: Parameters<typeof productionCustomerLabel>[0];
  } | null;
} | null, unitId: string | null) {
  const shipment = complaint?.dispatch;
  if (!complaint?.dispatch_id) return {};
  if (complaint.production_unit_id !== unitId) return { dispatch_customer: "Check unit links" };
  if (shipment?.status !== "DISPATCHED") return { dispatch_customer: "Unavailable" };
  return {
    dispatch_id: complaint.dispatch_id,
    build_dispatch_id: unitId ? complaint.dispatch_id : null,
    dispatch_number: shipment.dispatch_number,
    dispatched_at: shipment.dispatched_at,
    dispatch_customer: shipment.customer_id
      ? productionCustomerLabel(shipment.customer, shipment.customer_id)
      : "No customer linked",
  };
}

export function Phase9ListPage({
  config,
  complaintFilter, clearComplaintFilter,
  shipmentFilter, clearShipmentFilter, unitFilter, clearUnitFilter,
  queue: routeQueue,
  onQueueChange,
  dispatchHandoffId,
  dispatchUnitId,
  onDispatchHandoffClosed,
}: {
  config: Phase9Config;
  shipmentFilter?: string;
  unitFilter?: string;
  clearUnitFilter?: () => void;
  clearShipmentFilter?: () => void;
  complaintFilter?: string;
  clearComplaintFilter?: () => void;
  queue?: ComplaintQueue;
  onQueueChange?: (next: ComplaintQueue) => void;
  dispatchHandoffId?: string;
  dispatchUnitId?: string;
  onDispatchHandoffClosed?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState<{ actor?: string; id: string; table: string; links: Record<string, string | null> } | null>(null);
  const [warrantyClaim, setWarrantyClaim] = useState<WarrantyReviewClaim | null>(null);
  const [activeReturn, setActiveReturn] = useState<ReturnReviewRecord | null>(null);
  const { user } = useAuth();
  const isComplaintRegister = config.table === "customer_complaints";
  const singleTicket = isComplaintRegister && Boolean(complaintFilter);
  const isReturnRegister = config.table === "customer_returns";
  const isWarrantyRegister = config.table === "customer_warranty_claims";
  const columnCount =
    config.columns.length + (isComplaintRegister || isWarrantyRegister || isReturnRegister ? 1 : 0);
  const [localQueue, setLocalQueue] = useState<ComplaintQueue>("all");
  const queue = singleTicket ? "all" : routeQueue ?? localQueue;
  const cutoff = isComplaintRegister && (queue === "overdue" || queue === "response" || queue === "responseToday" || queue === "closureToday") ? complaintDay() : null;
  const setQueue = onQueueChange ?? setLocalQueue;
  const queryClient = useQueryClient();
  const {
    data = [],
    isFetching,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [config.table, user?.id, queue, cutoff, complaintFilter, shipmentFilter, unitFilter],
    queryFn: async () => {
      if (config.table === "customer_complaints") {
        if (queue !== "all" && !user) return [];
        const data = await serviceRows(() => {
          let query = supabase
            .from("customer_complaints")
            .select(
              "returns:customer_returns!customer_returns_complaint_id_fkey(return_code,status),claims:customer_warranty_claims!customer_warranty_claims_complaint_id_fkey(claim_code,eligibility_status),id,complaint_code,title,severity,status,owner_user_id,updated_at,customer_visible_update,description,response_due_date,closure_due_date,dispatch_id,production_unit_id,unit:production_units!customer_complaints_production_unit_id_fkey(serial_number,firmware_reference),dispatch:production_dispatches!customer_complaints_dispatch_id_fkey(dispatch_number,customer_id,customer:customers!production_dispatches_customer_id_fkey(id,legal_name,display_name,customer_code))",
              { count: "exact" },
            )
            .order("created_at", { ascending: false }).order("id");
          if (complaintFilter) query = query.eq("id", complaintFilter);
          else if (shipmentFilter) {
            query = query.eq("dispatch_id", shipmentFilter);
            if (unitFilter) query = query.eq("production_unit_id", unitFilter);
          }
          if (queue !== "all") {
            query = query.in("status", [...activeComplaintStates]);
            if (cutoff && queue === "responseToday") query = query.or(noRecordedResponse).eq("response_due_date", cutoff);
            else if (cutoff && queue === "closureToday") query = query.eq("closure_due_date", cutoff);
            else if (cutoff) query = queue === "response"
              ? query.or(noRecordedResponse).lt("response_due_date", cutoff)
              : query.lt("closure_due_date", cutoff);
            if (queue === "mine") query = query.eq("owner_user_id", user!.id);
            if (queue === "unassigned") query = query.is("owner_user_id", null);
          }
          return query;
        });
        return (data ?? []).map((record): Record<string, unknown> => ({
          ...record,
          pendingReturns: record.returns?.filter(item => item.status !== "CLOSED").map(item => item.return_code) ?? [],
          pendingClaims: record.claims?.filter(item => item.eligibility_status === "REVIEW_REQUIRED").map(item => item.claim_code) ?? [],
          dispatch_customer: record.dispatch
            ? productionCustomerLabel(record.dispatch.customer, record.dispatch.customer_id)
            : record.dispatch_id ? "Unavailable" : null,
          build_dispatch_id: record.dispatch_id,
          dispatch_number:
            record.dispatch?.dispatch_number ?? (record.dispatch_id ? "Unavailable" : null),
          shipped_serial: record.unit?.serial_number ?? (record.production_unit_id ? "Unavailable" : null),
          firmware_reference: record.unit
            ? record.unit.firmware_reference?.trim() || "Not recorded"
            : record.production_unit_id ? "Unavailable" : null,
        }));
      }
      if (config.table === "customer_warranty_claims") {
        const data = await serviceRows(() => {
          const query = supabase
          .from("customer_warranty_claims")
          .select(
            "id,claim_code,claim_summary,complaint_id,production_unit_id,eligibility_status,eligibility_notes,status,unit:production_units!customer_warranty_claims_production_unit_id_fkey(serial_number,firmware_reference),complaint:customer_complaints!customer_warranty_claims_complaint_id_fkey(complaint_code,dispatch_id,production_unit_id,dispatch:production_dispatches!customer_complaints_dispatch_id_fkey(dispatch_number,dispatched_at,status,customer_id,customer:customers!production_dispatches_customer_id_fkey(id,legal_name,display_name,customer_code)))",
            { count: "exact" },
          )
          .order("created_at", { ascending: false }).order("id");
          return complaintFilter ? query.eq("complaint_id", complaintFilter) : query;
        });
        return (data ?? []).map((claim): Record<string, unknown> => ({
          ...claim,
          ...complaintShipment(claim.complaint, claim.production_unit_id),
          complaint_code:
            claim.complaint?.complaint_code ?? (claim.complaint_id ? "Unavailable" : null),
          shipped_serial: claim.unit?.serial_number ?? (claim.production_unit_id ? "Unavailable" : null),
          firmware_reference: claim.unit ? claim.unit.firmware_reference?.trim() || "Not recorded" : claim.production_unit_id ? "Unavailable" : null,
        }));
      }
      if (config.table === "customer_returns") {
        const data = await serviceRows(() => {
          const query = supabase
          .from("customer_returns")
          .select(
            "id,return_code,received_date,return_reason,status,disposition,production_unit_id,unit:production_units!customer_returns_production_unit_id_fkey(serial_number,firmware_reference),warranty_claim_id,warranty:customer_warranty_claims!customer_returns_warranty_claim_id_fkey(claim_code,eligibility_status,production_unit_id,complaint_id),complaint_id,complaint:customer_complaints!customer_returns_complaint_id_fkey(complaint_code,dispatch_id,production_unit_id,dispatch:production_dispatches!customer_complaints_dispatch_id_fkey(dispatch_number,dispatched_at,status,customer_id,customer:customers!production_dispatches_customer_id_fkey(id,legal_name,display_name,customer_code)))",
            { count: "exact" },
          )
          .order("created_at", { ascending: false }).order("id");
          return complaintFilter ? query.eq("complaint_id", complaintFilter) : query;
        });
        return (data ?? []).map((record): Record<string, unknown> => ({
          ...record,
          claim_code: record.warranty?.claim_code ?? (record.warranty_claim_id ? "Unavailable" : null),
          warranty_review: record.warranty?.production_unit_id && record.warranty.production_unit_id !== record.production_unit_id ||
            record.warranty?.complaint_id && record.warranty.complaint_id !== record.complaint_id
            ? "Check claim links"
            : record.warranty?.eligibility_status ?? (record.warranty_claim_id ? "Unavailable" : null),
          ...complaintShipment(record.complaint, record.production_unit_id),
          complaint_code:
            record.complaint?.complaint_code ?? (record.complaint_id ? "Unavailable" : null),
          shipped_serial: record.unit?.serial_number ?? (record.production_unit_id ? "Unavailable" : null),
          firmware_reference: record.unit ? record.unit.firmware_reference?.trim() || "Not recorded" : record.production_unit_id ? "Unavailable" : null,
        }));
      }
      const { data, error } = await sb
        .from(config.table)
        .select(["id", ...config.columns.map((column) => column.key)].join(","))
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Record<string, unknown>[];
    },
  });
  const activeReceipt = receipt && user && receipt.actor === user.id && receipt.table === config.table
    ? receipt : null;
  const savedId = activeReceipt?.id;
  const saved = savedId && !isError && !isFetching ? data.find(row => row.id === savedId) : null;
  const mismatch = saved && activeReceipt && Object.entries(activeReceipt.links)
    .some(([field, expected]) => (saved[field] ?? null) !== expected);
  const kind = isComplaintRegister ? "Complaint" : isWarrantyRegister ? "Warranty claim" : "Return";
  const code = !mismatch && saved?.[isComplaintRegister ? "complaint_code" : isWarrantyRegister ? "claim_code" : "return_code"];
  return (
    <section className="space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">{config.eyebrow}</p>
          <h1 className="mt-1 text-2xl font-semibold">{config.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{config.description}</p>
        </div>
        {complaintFilter && <Button variant="outline" onClick={clearComplaintFilter}>Show all records</Button>}
        {unitFilter && <Button variant="outline" onClick={clearUnitFilter}>Show all units on dispatch</Button>}
        {shipmentFilter && <Button variant="outline" onClick={clearShipmentFilter}>Clear dispatch filter</Button>}
        {!singleTicket && <PermissionGate permission={phase9WritePermissions[config.table]}>
          {shipmentFilter ? <Button asChild>
            <Link to="/customer-service" search={unitFilter ? { dispatch: shipmentFilter, unit: unitFilter } : { dispatch: shipmentFilter }}>
              {unitFilter ? "Register complaint for this unit" : "Register complaint for this dispatch"}
            </Link>
          </Button> : <Button onClick={() => setOpen(true)}>
            <Plus />
            {config.createLabel ?? "New record"}
          </Button>}
        </PermissionGate>}
      </div>
      {shipmentFilter && <p role="status">{unitFilter ? "Showing this unit on the selected dispatch only." : "Showing complaints for the selected dispatch only."} Queue filters apply within this dispatch.</p>}
      {complaintFilter && <p role="status">Showing records for the selected complaint only.</p>}
      {isComplaintRegister && !singleTicket && (
        <div role="group" aria-label="Complaint queue" className="flex flex-wrap gap-2">
          {(Object.keys(complaintQueues) as ComplaintQueue[]).map((key) => (
            <Button
              key={key}
              size="sm"
              variant={queue === key ? "default" : "outline"}
              aria-pressed={queue === key}
              onClick={() => {
                setReceipt(null);
                setQueue(key);
              }}
            >
              {complaintQueues[key]}
            </Button>
          ))}
        </div>
      )}
      {cutoff && <p className="text-sm text-muted-foreground">{queue === "responseToday"
        ? "Open complaints with no customer update recorded and response due on " + cutoff + " UTC."
        : queue === "closureToday" ? "Open complaints with closure due on " + cutoff + " UTC."
        : queue === "response"
        ? "Open complaints with no customer update recorded and response due before " + cutoff + " UTC."
        : "Open complaints due before " + cutoff + " UTC. Records without a closure date are excluded."}</p>}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {config.columns.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
              {isComplaintRegister && <TableHead>Owner</TableHead>}
              {(isWarrantyRegister || isReturnRegister) && <TableHead>Review</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell
                  className="py-10 text-center"
                  colSpan={columnCount}
                >
                  Records could not be loaded.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell className="py-10 text-center" colSpan={columnCount}>
                  Loading…
                </TableCell>
              </TableRow>
            ) : data.length ? (
              data.map((record) => (
                <TableRow key={String(record.id)} className={record.id === savedId ? "bg-primary/5" : undefined}>
                  {config.columns.map((column) => (
                    <TableCell key={column.key}>
                      {column.key === "complaint_code" && (isReturnRegister || isWarrantyRegister) &&
                        typeof record.complaint_id === "string" && typeof record.complaint_code === "string" &&
                        record.complaint_code !== "Unavailable"
                        ? <Link className="text-primary underline" to="/customer-service/complaints" search={{ complaint: record.complaint_id }}>
                            {record.complaint_code}
                          </Link>
                        : column.key === "dispatch_number" && typeof record.dispatch_id === "string" &&
                        typeof record.dispatch_number === "string" && record.dispatch_number !== "Unavailable"
                        ? <PermissionGate permission="production.view" fallback={record.dispatch_number}>
                          <Link className="text-primary hover:underline" to="/production/dispatch" search={{ shipment: record.dispatch_id }}>
                            {record.dispatch_number}
                          </Link>
                        </PermissionGate>
                        : ["complaint_code", "dispatch_number", "dispatch_customer", "shipped_serial", "claim_code", "disposition"].includes(column.key)
                        ? String(record[column.key] ?? "—")
                        : column.key === "firmware_reference" ? <>
                          {String(record.firmware_reference ?? "—")}
                          <ShippedBuild dispatchId={typeof record.build_dispatch_id === "string" ? record.build_dispatch_id : null}
                            unitId={typeof record.production_unit_id === "string" ? record.production_unit_id : null} />
                        </> : String(record[column.key] ?? "—").replaceAll("_", " ")}
                    </TableCell>
                  ))}
                  {isComplaintRegister && (
                    <TableCell>
                      {Array.isArray(record.pendingClaims) && record.pendingClaims.length > 0 &&
                        <Link className="block text-primary underline" to="/customer-service/warranty" search={{ complaint: String(record.id) }}>
                          Review warranty · {record.pendingClaims.join(", ")}
                        </Link>}
                      {Array.isArray(record.pendingReturns) && record.pendingReturns.length > 0 &&
                        <Link className="block text-primary underline" to="/customer-service/returns" search={{ complaint: String(record.id) }}>
                          Open returns · {record.pendingReturns.join(", ")}
                        </Link>}
                      {activeComplaintStates.some(state => state === record.status) && <>
                        {Array.isArray(record.pendingClaims) && !record.pendingClaims.length &&
                          <PermissionGate permission={phase9WritePermissions.customer_warranty_claims}>
                            <Link className="block text-primary underline" to="/customer-service/warranty" search={{ complaint: String(record.id) }}>
                              Warranty history and registration
                            </Link>
                          </PermissionGate>}
                        {Array.isArray(record.pendingReturns) && !record.pendingReturns.length &&
                          <PermissionGate permission={phase9WritePermissions.customer_returns}>
                            <Link className="block text-primary underline" to="/customer-service/returns" search={{ complaint: String(record.id) }}>
                              Return history and registration
                            </Link>
                          </PermissionGate>}
                      </>}
                      {record.owner_user_id ? (
                        record.owner_user_id === user?.id ? "Assigned to me" : "Assigned"
                      ) : (
                        <>
                          <span>Unassigned</span>
                          {activeComplaintStates.some((state) => state === record.status) && (
                            <PermissionGate permission="customer_service.edit">
                              <PermissionGate permission="customer_service.approve">
                                <TakeComplaint
                                  id={String(record.id)}
                                  code={String(record.complaint_code)}
                                />
                              </PermissionGate>
                            </PermissionGate>
                          )}
                        </>
                      )}
                      {typeof record.owner_user_id === "string" && record.owner_user_id === user?.id && (
                        <PermissionGate permission="customer_service.edit">
                          <ComplaintReview record={record} />
                        </PermissionGate>
                      )}
                      {typeof record.customer_visible_update === "string" && (
                        <details className="max-w-xs whitespace-pre-wrap break-words">
                          <summary>Customer update</summary>
                          {record.customer_visible_update}
                        </details>
                      )}
                    </TableCell>
                  )}
                  {isReturnRegister && (
                    <TableCell>
                      {typeof record.disposition === "string" && record.disposition && (
                        <details>
                          <summary>Disposition</summary>
                          <p className="whitespace-pre-wrap break-words">{record.disposition}</p>
                        </details>
                      )}
                      <PermissionGate permission="customer_service.edit">
                        {(["EXPECTED", "RECEIVED", "ANALYSIS"].includes(String(record.status)) || (record.status === "CLOSED" && Boolean(record.production_unit_id))) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setActiveReturn({
                                id: String(record.id),
                                code: String(record.return_code),
                                requiresSerial: Boolean(record.production_unit_id),
                                unitId: typeof record.production_unit_id === "string" ? record.production_unit_id : null,
                                receivedDate: typeof record.received_date === "string" ? record.received_date : null,
                                status: String(record.status),
                              })
                            }
                          >
                            {record.status === "CLOSED" ? "View return shipment" : "Update return"}
                          </Button>
                        )}
                      </PermissionGate>
                    </TableCell>
                  )}
                  {isWarrantyRegister && (
                    <TableCell>
                      {typeof record.eligibility_notes === "string" &&
                        record.eligibility_notes.trim() && (
                          <details className="max-w-sm text-sm">
                            <summary className="cursor-pointer text-primary">
                              Decision evidence
                            </summary>
                            <p className="mt-1 whitespace-pre-wrap break-words">
                              {record.eligibility_notes}
                            </p>
                          </details>
                        )}
                      <PermissionGate permission="customer_service.edit">
                        {record.eligibility_status === "REVIEW_REQUIRED" &&
                          record.status === "OPEN" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setWarrantyClaim({
                                  id: String(record.id),
                                  code: String(record.claim_code),
                                  buildDispatchId: typeof record.build_dispatch_id === "string" ? record.build_dispatch_id : null,
                                  unitId: typeof record.production_unit_id === "string" ? record.production_unit_id : null,
                                serial: typeof record.shipped_serial === "string" ? record.shipped_serial : null,
                                firmware: typeof record.firmware_reference === "string" ? record.firmware_reference : null,
                                dispatch: typeof record.dispatch_number === "string" ? record.dispatch_number : null,
                                dispatchedAt: typeof record.dispatched_at === "string" ? record.dispatched_at : null,
                                })
                              }
                            >
                              Review eligibility
                            </Button>
                          )}
                      </PermissionGate>
                    </TableCell>
                  )}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  className="py-10 text-center text-muted-foreground"
                  colSpan={columnCount}
                >
                  {singleTicket ? "The selected complaint is unavailable." : unitFilter ? "No accessible complaints match this unit, dispatch and queue." : shipmentFilter ? "No accessible complaints match this dispatch and queue." : "No records yet."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
      <PermissionGate permission={phase9WritePermissions[config.table]}>
        {activeReturn && (
          <ReturnProgressDialog
            key={activeReturn.id}
            record={activeReturn}
            onClose={() => setActiveReturn(null)}
            onSaved={() => {
              void queryClient.invalidateQueries({ queryKey: [config.table] });
              void queryClient.invalidateQueries({ queryKey: ["customer_complaints"] });
            }}
          />
        )}
        {warrantyClaim && (
          <WarrantyEligibilityDialog
            key={warrantyClaim.id}
            claim={warrantyClaim}
            onClose={() => setWarrantyClaim(null)}
            onSaved={() => {
              for (const key of [config.table, "customer_complaints", "customer_returns", "return-warranty-claims"])
                void queryClient.invalidateQueries({ queryKey: [key] });
            }}
          />
        )}
        {savedId && (
          <div role={mismatch ? "alert" : "status"} className="text-sm text-muted-foreground">
            {code
              ? `${kind} ${String(code)} registered.`
              : mismatch
                ? isComplaintRegister ? "The saved complaint has a different dispatch or unit. Check the link before continuing. Do not submit again." : "The saved record has different source links. Check the complaint, claim and unit before continuing. Do not submit again."
                : kind + " saved. Waiting to verify the reference and source links."}
            {!code && <Button variant="link" disabled={isFetching} onClick={() => void refetch()}>
              Refresh {kind.toLowerCase()}
            </Button>}
          </div>
        )}
        <CreateDialog
          key={JSON.stringify([user?.id, config.table, dispatchHandoffId, dispatchUnitId, complaintFilter])}
          sourceId={complaintFilter}
          config={config}
          initialDispatchId={dispatchHandoffId}
          initialUnitId={dispatchUnitId}
          open={open || Boolean(dispatchHandoffId)}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next && dispatchHandoffId) onDispatchHandoffClosed?.();
          }}
          onSaved={(id, links) => {
            if (isComplaintRegister || isWarrantyRegister || isReturnRegister) {
              setReceipt({id, actor: user?.id, table: config.table, links});
            }
            if (isWarrantyRegister || isReturnRegister) void queryClient.invalidateQueries({queryKey: ["customer_complaints"]});
            if (isComplaintRegister) void queryClient.invalidateQueries({queryKey: ["warranty-complaints"]});
            if (isWarrantyRegister) void queryClient.invalidateQueries({queryKey: ["return-warranty-claims"]});
            if (config.table === "customer_complaints") {
              void queryClient.invalidateQueries({ queryKey: ["sales_overview"] });
              void queryClient.invalidateQueries({ queryKey: ["department_dashboard", "operations"] });
              void queryClient.invalidateQueries({ queryKey: ["department_dashboard", "service"] });
              setQueue("all");

            }
            void queryClient.invalidateQueries({ queryKey: [config.table] });
          }}
        />
      </PermissionGate>
    </section>
  );
}
function CreateDialog({
  sourceId,
  config,
  initialDispatchId,
  initialUnitId,
  open,
  onOpenChange,
  onSaved,
}: {
  config: Phase9Config;
  initialDispatchId?: string;
  initialUnitId?: string;
  sourceId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (id: string, links: Record<string, string | null>) => void;
}) {
  const { user } = useAuth();
  const [values, setValues] = useState<Record<string, string>>((): Record<string, string> => sourceId ? { complaint_id: sourceId } : initialDispatchId ? { dispatch_id: initialDispatchId, production_unit_id: initialUnitId ?? "" } : {});
  const [dispatchNumber, setDispatchNumber] = useState("");
  const [searchedDispatchNumber, setSearchedDispatchNumber] = useState("");
  const isComplaint = config.table === "customer_complaints";
  const dispatches = useQuery({
    queryKey: ["complaint-dispatches", user?.id, initialDispatchId, searchedDispatchNumber],
    enabled: Boolean(open && isComplaint && user),
    queryFn: async () => {
      const query = supabase
        .from("production_dispatches")
        .select("id,dispatch_number,dispatched_at,carrier_name,tracking_reference,customer_id,customer:customers!production_dispatches_customer_id_fkey(id,legal_name,display_name,customer_code)")
        .eq("status", "DISPATCHED");
      if (initialDispatchId) {
        const { data, error } = await query.eq("id", initialDispatchId).maybeSingle();
        if (error) throw error;
        return data ? [data] : [];
      }
      const { data, error } = await (searchedDispatchNumber
        ? query.eq("dispatch_number", searchedDispatchNumber)
        : query
      ).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  const selectedDispatch = dispatches.data?.find((item) => item.id === values.dispatch_id);
  const [serial, setSerial] = useState("");
  const [serialFilter, setSerialFilter] = useState("");
  const searchPending = serial.trim() !== serialFilter;
  function resetSerial() {
    setSerial("");
    setSerialFilter("");
  }
  const shippedUnits = useQuery({
    queryKey: ["complaint-shipped-units", user?.id, selectedDispatch?.id, serialFilter],
    enabled: Boolean(open && selectedDispatch),
    queryFn: async () => {
      return readInventoryPages(async (start, end) => {
      const query = supabase
        .from("production_dispatch_units")
        .select("*,unit:production_units!inner(serial_number,firmware_reference,work_order:work_orders(work_order_number,product_name,product_variant))", { count: "exact" })
        .eq("dispatch_id", selectedDispatch!.id);
      const { data, count, error } = await (serialFilter
        ? query.eq("unit.serial_number", serialFilter)
        : query).order("id").range(start, end);
      if (error) throw error;
      return {data, count};
      });
    },
  });
  const selectedUnit = shippedUnits.data?.find((line) => line.production_unit_id === values.production_unit_id);
  const usesComplaintSource =
    config.table === "customer_warranty_claims" || config.table === "customer_returns";
  const claims = useQuery({
    queryKey: ["return-warranty-claims", user?.id, sourceId],
    enabled: Boolean(open && config.table === "customer_returns" && user),
    queryFn: () => serviceRows(() => {
      const query = supabase
        .from("customer_warranty_claims")
        .select(
          "id,claim_code,eligibility_status,complaint_id,production_unit_id,unit:production_units!customer_warranty_claims_production_unit_id_fkey(serial_number)",
          { count: "exact" },
        )
        .order("created_at", { ascending: false }).order("id");
      return sourceId ? query.eq("complaint_id", sourceId) : query;
    }),
  });
  const matchingClaims = claims.data?.filter(
    (item) => !values.complaint_id || item.complaint_id === values.complaint_id,
  );
  const selectedClaim = matchingClaims?.find((item) => item.id === values.warranty_claim_id);
  const complaints = useQuery({
    queryKey: ["warranty-complaints", user?.id, sourceId],
    enabled: Boolean(open && usesComplaintSource && user),
    queryFn: () => serviceRows(() => {
      const query = supabase
        .from("customer_complaints")
        .select("id,complaint_code,title,status,dispatch_id,production_unit_id,unit:production_units!customer_complaints_production_unit_id_fkey(serial_number),dispatch:production_dispatches!customer_complaints_dispatch_id_fkey(dispatch_number,dispatched_at,status,customer_id,customer:customers!production_dispatches_customer_id_fkey(id,legal_name,display_name,customer_code))", { count: "exact" })
        .order("created_at", { ascending: false }).order("id");
      return sourceId ? query.eq("id", sourceId) : query;
    }),
  });
  const sourceComplaint = complaints.isSuccess ? complaints.data.find((item) => item.id === values.complaint_id) : undefined;
  const sourceShipment = sourceComplaint ? complaintShipment(sourceComplaint, sourceComplaint.production_unit_id) : null;
  const conflictingUnits = Boolean(
    selectedClaim?.production_unit_id &&
      sourceComplaint?.production_unit_id &&
      selectedClaim.production_unit_id !== sourceComplaint.production_unit_id,
  );
  const mutation = useMutation({
    mutationFn: ({submitted}: {submitted: Record<string, string>; links: Record<string, string | null>}) => {
      const payload = Object.fromEntries(
        config.inputs
          .filter((i) => submitted[i.key] !== undefined && submitted[i.key] !== "")
          .map((i) => [i.key, i.type === "number" ? Number(submitted[i.key]) : submitted[i.key]]),
      );
      return savePhase9Record({ data: { table: config.table, payload } });
    },
    onSuccess: (record, {links}) => {
      if (!isComplaint && !usesComplaintSource) toast.success("Record saved");
      resetSerial();
      setValues(sourceId ? { complaint_id: sourceId } : {});
      onSaved(record.id, links);
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={next => !mutation.isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{config.createLabel ?? "New record"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          {config.inputs.map((input) => (
            <div className="grid gap-2" key={input.key}>
              <Label htmlFor={`phase9-${input.key}`}>
                {input.label}
                {input.required ? " *" : ""}
              </Label>
              {config.table === "customer_returns" && input.key === "warranty_claim_id" ? (
                <>
                  <Select
                    value={values.warranty_claim_id || "none"}
                    onValueChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        complaint_id:
                          matchingClaims?.find((claim) => claim.id === value)?.complaint_id ??
                          current.complaint_id,
                        warranty_claim_id: value === "none" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="phase9-warranty_claim_id" disabled={!claims.isSuccess}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No warranty claim</SelectItem>
                      {matchingClaims?.map((claim) => (
                        <SelectItem key={claim.id} value={claim.id}>
                          {claim.claim_code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedClaim && !conflictingUnits && (
                    <p className="text-sm">Warranty review · {selectedClaim.eligibility_status?.replaceAll("_", " ") || "Unavailable"}</p>
                  )}
                  {conflictingUnits && (
                    <p role="alert" className="text-destructive">
                      This claim and complaint identify different units. Verify the source records.
                    </p>
                  )}
                  {selectedClaim?.production_unit_id && !sourceComplaint?.production_unit_id && (
                    <p className="text-sm">
                      Claim serial · {selectedClaim.unit?.serial_number ?? "Unavailable"}
                    </p>
                  )}
                  {claims.isError && (
                    <p role="alert">
                      Warranty claims could not be loaded.{" "}
                      <Button variant="link" onClick={() => void claims.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                </>
              ) : usesComplaintSource && input.key === "complaint_id" ? (
                <>
                  <Select
                    value={values.complaint_id || "none"}
                    onValueChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        complaint_id: value === "none" ? "" : value,
                        warranty_claim_id: "",
                      }))
                    }
                  >
                    <SelectTrigger id="phase9-complaint_id" disabled={Boolean(sourceId) || !complaints.isSuccess}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No complaint</SelectItem>
                      {complaints.data?.map((complaint) => (
                        <SelectItem key={complaint.id} value={complaint.id}>
                          {complaint.complaint_code} · {complaint.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {sourceComplaint?.status === "CLOSED" && (
                    <p role="alert" className="text-destructive">
                      This complaint is closed. Select an active complaint for follow-up work.
                    </p>
                  )}
                  {sourceComplaint && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <dt>Source dispatch</dt>
                      <dd>{sourceShipment?.dispatch_number ?? (sourceComplaint.dispatch_id ? "Unavailable" : "Not linked")}</dd>
                      <dt>Dispatch customer</dt>
                      <dd>{sourceShipment?.dispatch_customer ?? "Not linked"}</dd>
                      <dt>Shipped serial</dt>
                      <dd>{sourceComplaint.unit?.serial_number ?? (sourceComplaint.production_unit_id ? "Unavailable" : "Not linked")}</dd>
                    </dl>
                  )}
                  {values.complaint_id && !sourceComplaint && (complaints.isError || complaints.isSuccess) && (
                    <div className="space-y-2">
                      <p role="alert" className="text-sm">The selected complaint could not be verified.</p>
                      {!sourceId && <Button type="button" size="sm" variant="outline"
                        onClick={() => setValues((current) => ({ ...current, complaint_id: "", warranty_claim_id: "" }))}>
                        Clear complaint and claim
                      </Button>}
                    </div>
                  )}
                  {complaints.isError && (
                    <p role="alert" className="text-sm text-muted-foreground">
                      Complaints could not be loaded.{" "}
                      <Button variant="link" onClick={() => void complaints.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    New claims start in Review required.
                  </p>
                </>
              ) : isComplaint && input.key === "production_unit_id" ? (
                <>
                  {selectedDispatch && !values.production_unit_id && (
                    <div className="flex flex-wrap gap-2">
                      <Input
                        className="min-w-36 flex-1"
                        aria-label="Shipped serial search"
                        placeholder="Scan or enter exact serial"
                        value={serial}
                        onChange={(event) => {
                          const next = event.target.value;
                          setSerial(next);
                          if (!next.trim()) setSerialFilter("");
                          setValues((current) => ({ ...current, production_unit_id: "" }));
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            setSerialFilter(serial.trim());
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setSerialFilter(serial.trim())}
                      >
                        Find unit
                      </Button>
                      {serial && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            resetSerial();
                            setValues((current) => ({ ...current, production_unit_id: "" }));
                          }}
                        >
                          Clear serial
                        </Button>
                      )}
                    </div>
                  )}
                  {!searchPending &&
                    serialFilter &&
                    selectedDispatch &&
                    shippedUnits.isSuccess &&
                    !values.production_unit_id && (
                      <p role="status" className="text-sm text-muted-foreground">
                        {shippedUnits.data.length
                          ? "Select the matching unit below"
                          : "No accessible unit on this dispatch matches"}{" "}
                        · {serialFilter}
                      </p>
                    )}
                  <Select value={values.production_unit_id || "none"} onValueChange={(value) =>
                    setValues((previous) => ({ ...previous, production_unit_id: value === "none" ? "" : value }))
                  }>
                    <SelectTrigger
                      id="phase9-production_unit_id"
                      disabled={searchPending || !selectedDispatch || !shippedUnits.isSuccess}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No unit selected</SelectItem>
                      {shippedUnits.data?.map((line) => (
                        <SelectItem key={line.production_unit_id} value={line.production_unit_id}>
                          {line.unit.serial_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {initialUnitId && values.production_unit_id === initialUnitId && !selectedUnit && shippedUnits.isSuccess && (
                    <p role="alert">This unit could not be verified on the dispatch. Check the shipment and select an accessible serial.</p>
                  )}
                  {selectedUnit && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <dt>Shipped serial</dt>
                      <dd>{selectedUnit.unit.serial_number}</dd>
                      <dt>Work order</dt>
                      <dd>{selectedUnit.unit.work_order?.work_order_number ?? "Unavailable"}</dd>
                      <dt>Product</dt>
                      <dd>{selectedUnit.unit.work_order?.product_name ?? "Unavailable"}</dd>
                      <dt>Build variant</dt>
                      <dd>{selectedUnit.unit.work_order?.product_variant || "Unavailable"}</dd>
                      <dt>Hardware at dispatch</dt>
                      <dd>{selectedUnit.shipped_eol_id && selectedUnit.shipped_hw_revision?.trim() || "Not recorded"}</dd>
                      <dt>Firmware at dispatch</dt>
                      <dd>{selectedUnit.shipped_eol_id && selectedUnit.shipped_fw_revision?.trim() || "Not recorded"}</dd>
                      <dt>Current firmware reference</dt>
                      <dd>{selectedUnit.unit.firmware_reference?.trim() || "Not recorded"}</dd>
                    </dl>
                  )}
                  {selectedDispatch && shippedUnits.isError && (
                    <p role="alert" className="text-sm text-destructive">
                      Shipped units could not be loaded.
                      <Button variant="link" onClick={() => void shippedUnits.refetch()}>Retry</Button>
                    </p>
                  )}
                </>
              ) : isComplaint && input.key === "dispatch_id" ? (
                <>
                  {!initialDispatchId && !values.dispatch_id && (
                    <div className="flex gap-2">
                      <Input
                        aria-label="Dispatch number search"
                        placeholder="Exact dispatch number"
                        value={dispatchNumber}
                        onChange={(event) => setDispatchNumber(event.target.value)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setSearchedDispatchNumber(dispatchNumber.trim())}
                      >
                        Find dispatch
                      </Button>
                      {searchedDispatchNumber && (
                        <Button type="button" variant="ghost" onClick={() => {
                          setDispatchNumber("");
                          setSearchedDispatchNumber("");
                        }}>
                          Clear search
                        </Button>
                      )}
                    </div>
                  )}
                  {searchedDispatchNumber && dispatches.isSuccess && dispatches.data.length === 0 && (
                    <p role="status" className="text-sm text-muted-foreground">
                      No accessible completed dispatch matches that number.
                    </p>
                  )}
                  <Select
                    value={values.dispatch_id || "none"}
                    onValueChange={(value) => {
                      resetSerial();
                      setValues((current) => ({
                        ...current,
                        dispatch_id: value === "none" ? "" : value,
                        production_unit_id: "",
                      }));
                    }}
                  >
                    <SelectTrigger id="phase9-dispatch_id" disabled={!dispatches.isSuccess}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No dispatch</SelectItem>
                      {dispatches.data?.map((dispatch) => (
                        <SelectItem key={dispatch.id} value={dispatch.id}>
                          {dispatch.dispatch_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedDispatch && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <dt>Dispatch customer</dt>
                      <dd>{selectedDispatch.customer_id
                        ? productionCustomerLabel(selectedDispatch.customer, selectedDispatch.customer_id)
                        : "No customer linked"}</dd>
                      <dt>Dispatched (UTC)</dt>
                      <dd>{selectedDispatch.dispatched_at?.slice(0, 10) ?? "Unavailable"}</dd>
                      <dt>Carrier</dt>
                      <dd>{selectedDispatch.carrier_name || "Unavailable"}</dd>
                      <dt>Tracking reference</dt>
                      <dd>{selectedDispatch.tracking_reference || "Unavailable"}</dd>
                    </dl>
                  )}
                  {dispatches.isSuccess && values.dispatch_id &&
                    !dispatches.data.some((item) => item.id === values.dispatch_id) && (
                      <p role="alert" className="text-sm text-destructive">
                        This dispatch is unavailable. Close the handoff or clear the selection to register an unlinked complaint.
                      </p>
                    )}
                  {values.dispatch_id && (dispatches.isError || (dispatches.isSuccess && !selectedDispatch)) && (
                    <Button type="button" variant="outline" size="sm"
                        onClick={() => {
                          resetSerial();
                          setValues((current) => ({
                            ...current,
                            dispatch_id: "",
                            production_unit_id: "",
                          }));
                        }}
                      >
                      Clear dispatch and serial
                    </Button>
                  )}
                  {dispatches.isPending && (
                    <p className="text-sm text-muted-foreground">Loading completed dispatches…</p>
                  )}
                  {dispatches.isError && (
                    <p className="text-sm text-muted-foreground">
                      Dispatches could not be loaded.{" "}
                      <Button variant="link" onClick={() => void dispatches.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                </>
              ) : input.type === "textarea" ? (
                <Textarea
                  id={`phase9-${input.key}`}
                  value={values[input.key] ?? ""}
                  onChange={(e) => setValues({ ...values, [input.key]: e.target.value })}
                />
              ) : input.options ? (
                <Select
                  value={values[input.key] ?? ""}
                  onValueChange={(value) => setValues({ ...values, [input.key]: value })}
                >
                  <SelectTrigger id={`phase9-${input.key}`}>
                    <SelectValue placeholder={`Select ${input.label.toLowerCase()}`} />
                  </SelectTrigger>
                  <SelectContent>
                    {input.options.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={`phase9-${input.key}`}
                  type={input.type ?? "text"}
                  value={values[input.key] ?? ""}
                  onChange={(e) => setValues({ ...values, [input.key]: e.target.value })}
                />
              )}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              (Boolean(sourceId) && (sourceId !== values.complaint_id || complaints.isFetching || !sourceComplaint)) ||
              (isComplaint && Boolean(serial.trim()) && (searchPending || !selectedUnit)) ||
              sourceComplaint?.status === "CLOSED" ||
              (usesComplaintSource && Boolean(values.complaint_id) && !sourceComplaint) ||
              (Boolean(values.warranty_claim_id) &&
                (!claims.isSuccess ||
                  !selectedClaim ||
                  conflictingUnits ||
                  (selectedClaim.complaint_id ?? "") !== (values.complaint_id ?? ""))) ||
              config.inputs.some((i) => i.required && !values[i.key]?.trim()) ||
              (isComplaint && Boolean(values.production_unit_id) &&
                (shippedUnits.isFetching || !shippedUnits.isSuccess || !shippedUnits.data.some((line) =>
                  line.production_unit_id === values.production_unit_id
                ))) ||
              (isComplaint &&
                Boolean(values.dispatch_id) &&
                (dispatches.isFetching || !dispatches.isSuccess ||
                  !dispatches.data.some((item) => item.id === values.dispatch_id)))
            }
            onClick={() => {
              const links: Record<string, string | null> = {};
              if (isComplaint) {
                links.dispatch_id = values.dispatch_id || null;
                links.production_unit_id = values.production_unit_id || null;
              } else if (usesComplaintSource) {
                links.complaint_id = values.complaint_id || null;
                links.production_unit_id = selectedClaim?.production_unit_id ?? sourceComplaint?.production_unit_id ?? null;
                if (config.table === "customer_returns") links.warranty_claim_id = values.warranty_claim_id || null;
              }
              mutation.mutate({submitted: values, links});
            }}
          >
            {mutation.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type WarrantyReviewClaim = {
  buildDispatchId: string | null;
  unitId: string | null;
  id: string;
  code: string;
  serial: string | null;
  firmware: string | null;
  dispatch: string | null;
  dispatchedAt: string | null;
};

function WarrantyEligibilityDialog({
  claim,
  onClose,
  onSaved,
}: {
  claim: WarrantyReviewClaim;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [calculate, setCalculate] = useState(false);
  const [policy, setPolicy] = useState("");
  const [duration, setDuration] = useState("");
  const [unit, setUnit] = useState<"months" | "days">("months");
  const [boundary, setBoundary] = useState<"" | "through" | "before">("");
  const build = useShippedBuild(claim.buildDispatchId, claim.unitId);
  const shipment = build.isSuccess && !build.isFetching ? build.data : null;
  const verified = Boolean(claim.buildDispatchId && claim.unitId && claim.serial?.trim() &&
    claim.dispatch?.trim() && shipment?.unit?.serial_number === claim.serial &&
    shipment?.dispatch.dispatch_number === claim.dispatch && claim.dispatchedAt &&
    shipment.dispatch.dispatched_at && Date.parse(shipment.dispatch.dispatched_at) === Date.parse(claim.dispatchedAt));
  const end = verified && claim.dispatchedAt && boundary
    ? warrantyEnd(claim.dispatchedAt, duration, unit, boundary) : null;
  const evidence = calculate && end && claim.dispatchedAt
    ? [notes.trim(), "Policy " + policy.trim() + " · " + claim.dispatch + " · " + claim.serial,
       "Dispatch UTC " + new Date(claim.dispatchedAt).toISOString().slice(0, 10) +
       " + " + duration + " " + unit + " (" + boundary + " term date). Last covered UTC day " + end].join("\n")
    : notes;
  const invalid = !notes.trim() || evidence.length > 2000 || (calculate && (!end || !policy.trim()));
  const decision = useMutation({
    mutationFn: (eligibility: "IN_WARRANTY" | "OUT_OF_WARRANTY") =>
      recordWarrantyEligibility({ data: { claimId: claim.id, eligibility, notes: evidence } }),
    onSuccess: () => {
      toast.success("Warranty eligibility recorded");
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !decision.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Review warranty eligibility · {claim.code}</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt>Shipped serial</dt><dd>{claim.serial ?? "Unavailable"}</dd>
          <dt>Current firmware reference</dt><dd>{claim.firmware?.trim() || "Unavailable"}</dd>
          <dt>Shipped build</dt><dd><BuildDetails build={build} /></dd>
          <dt>Completed dispatch</dt><dd>{claim.dispatch ?? "Unavailable"}</dd>
          <dt>Dispatch date (UTC)</dt><dd>{claim.dispatchedAt?.slice(0, 10) ?? "Unavailable"}</dd>
        </dl>
        <p className="text-sm text-muted-foreground">
          Verify the applicable warranty terms against this evidence before recording eligibility.
        </p>
        {!verified && !build.isFetching && <p className="text-sm">
          Dispatch and serial could not be verified together. Use manual evidence or recheck the shipment.
        </p>}
        {(verified || calculate) && (
          <fieldset className="grid gap-2 text-sm" disabled={decision.isPending}>
            <label className="flex items-center gap-2"><input type="checkbox" checked={calculate}
              onChange={event => setCalculate(event.target.checked)} /> Calculate from dispatch using policy terms</label>
            {calculate && <>
              <Input aria-label="Warranty policy reference" placeholder="Policy reference and revision" maxLength={160}
                value={policy} onChange={event => setPolicy(event.target.value)} />
              <div className="flex gap-2">
                <Input aria-label="Warranty duration" placeholder="Duration" inputMode="numeric"
                  value={duration} onChange={event => setDuration(event.target.value)} />
                <select className="rounded-md border bg-background" aria-label="Duration unit" value={unit}
                  onChange={event => setUnit(event.target.value === "days" ? "days" : "months")}>
                  <option value="months">Calendar months</option><option value="days">Days</option>
                </select>
              </div>
              <select className="rounded-md border bg-background p-2" aria-label="Coverage end rule" value={boundary}
                onChange={event => setBoundary(event.target.value as typeof boundary)}>
                <option value="">Select policy end rule</option>
                <option value="through">Covered through the term date</option>
                <option value="before">Coverage ends the day before</option>
              </select>
              {unit === "months" && <p>Dates beyond the end of a month use its last day.</p>}
              <p role="status">{end ? "Last covered UTC day · " + end : "Enter a positive whole duration and select the end rule."}</p>
            </>}
          </fieldset>
        )}
        {evidence.length > 2000 && <p role="alert">Shorten the evidence by {evidence.length - 2000} characters.</p>}
        <Label htmlFor="warranty-review-notes">Decision evidence</Label>
        <Textarea
          id="warranty-review-notes"
          value={notes}
          maxLength={2000}
          onChange={(event) => setNotes(event.target.value)}
        />
        <DialogFooter>
          <Button
            variant="outline"
            disabled={decision.isPending || invalid}
            onClick={() => decision.mutate("OUT_OF_WARRANTY")}
          >
            Out of warranty
          </Button>
          <Button
            disabled={decision.isPending || invalid}
            onClick={() => decision.mutate("IN_WARRANTY")}
          >
            In warranty
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReturnProgressDialog({
  record,
  onClose,
  onSaved,
}: {
  record: ReturnReviewRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [receivedDate, setReceivedDate] = useState("");
  const [receivedSerial, setReceivedSerial] = useState("");
  const [repairCompleted, setRepairCompleted] = useState("");
  const [tracking, setTracking] = useState("");
  const [retestResult, setRetestResult] = useState("");
  const [retestNote, setRetestNote] = useState("");
  const [retestRequest, setRetestRequest] = useState<string | null>(null);
  const [disposition, setDisposition] = useState("");
  const receiving = record.status === "EXPECTED";
  const closing = record.status === "ANALYSIS";
  const closed = record.status === "CLOSED";
  const label = closed ? "Return shipment" : receiving ? "Record receipt" : closing ? "Close return" : "Start analysis";
  const { user } = useAuth();
  const showRetest = (closing || closed) && Boolean(record.unitId && record.receivedDate && user);
  const shipmentRecord = useQuery({
    queryKey: ["return-shipment", user?.id, record.id],
    enabled: showRetest,
    queryFn: () => readCustomerReturnShipment({ data: { returnId: record.id } }),
  });
  const retest = useQuery({
    queryKey: ["return-eol-evidence", user?.id, record.id, record.unitId, record.receivedDate],
    enabled: showRetest,
    queryFn: async () => {
      const { data, error } = await supabase.from("production_unit_tests")
        .select("id,result,tested_at,approved_at,approved_by,measured_data")
        .eq("production_unit_id", record.unitId!)
        .ilike("test_type", "EOL")
        .gte("tested_at", record.receivedDate!)
        .order("tested_at", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const recordRetest = useMutation({
    mutationFn: async () => {
      const request = retestRequest ?? crypto.randomUUID();
      setRetestRequest(request);
      const client = supabase as unknown as {
        rpc(name: "record_return_eol_retest", args: {
          p_return: string; p_request: string; p_result: string; p_note: string;
        }): PromiseLike<{ data: string | null; error: { code?: string; message: string } | null }>;
      };
      const { data, error } = await client.rpc("record_return_eol_retest", {
        p_return: record.id, p_request: request, p_result: retestResult, p_note: retestNote.trim(),
      });
      if (error?.code === "PGRST202") throw new Error("Return retest recording is unavailable in this environment.");
      if (error || data !== request) throw new Error(error?.message ?? "Retest recording could not be confirmed.");
    },
    onSuccess: async () => {
      toast.success("EOL retest recorded for QA approval");
      setRetestRequest(null);
      setRetestResult("");
      setRetestNote("");
      await retest.refetch();
    },
  });
  const repairTimestamp = repairCompleted ? new Date(repairCompleted) : null;
  const measurements = retest.data?.measured_data;
  const linkedToReturn = typeof measurements === "object" && measurements !== null &&
    !Array.isArray(measurements) && measurements.customer_return_id === record.id;
  const approvedTest = linkedToReturn && retest.isSuccess && retest.data?.result === "PASS" && retest.data.approved_at &&
    retest.data.approved_by && repairTimestamp && Number.isFinite(repairTimestamp.getTime()) &&
    Date.parse(retest.data.tested_at) >= repairTimestamp.getTime() ? retest.data : null;
  const shipment = useMutation({
    mutationFn: () => {
      if (!approvedTest || !repairTimestamp) throw new Error("An approved post-repair EOL test is required.");
      return recordCustomerReturnShipment({ data: {
        returnId: record.id,
        eolTestId: approvedTest.id,
        repairCompletedAt: repairTimestamp.toISOString(),
        tracking: tracking.trim(),
      } });
    },
    onSuccess: () => {
      toast.success("Return shipment recorded");
      void shipmentRecord.refetch();
      onSaved();
    },
  });
  const mutation = useMutation({
    mutationFn: () =>
      advanceCustomerReturn({
        data: {
          returnId: record.id,
          step: receiving
            ? { status: "RECEIVED", receivedDate, ...(record.requiresSerial ? { serial: receivedSerial.trim() } : {}) }
            : closing
              ? { status: "CLOSED", disposition }
              : { status: "ANALYSIS" },
        },
      }),
    onSuccess: () => {
      toast.success("Return updated");
      onSaved();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending && !shipment.isPending && !recordRetest.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {label} · {record.code}
          </DialogTitle>
        </DialogHeader>
        {receiving && (
          <div className="space-y-2">
            <Label htmlFor="return-received">Received date</Label>
            <Input
              id="return-received"
              type="date"
              value={receivedDate}
              onChange={(event) => setReceivedDate(event.target.value)}
            />
            {record.requiresSerial && (
              <>
                <Label htmlFor="return-received-serial">Serial on received unit</Label>
                <Input id="return-received-serial" value={receivedSerial} onChange={(event) => setReceivedSerial(event.target.value)} />
              </>
            )}
          </div>
        )}
        {showRetest && (
          <section aria-label="End-of-line test evidence" className="rounded-md border p-3 text-sm">
            <h3 className="font-medium">Latest EOL test since receipt date</h3>
            {retest.isPending && <p>Loading EOL test evidence…</p>}
            {retest.isError && (
              <p role="alert">EOL evidence is unavailable.
                <Button variant="link" onClick={() => void retest.refetch()}>Retry</Button>
              </p>
            )}
            {retest.isSuccess && (retest.data ? (
              <p>{retest.data.result} · {retest.data.tested_at.slice(0, 10)} UTC · {
                retest.data.approved_at ? "Approval recorded" : "Approval pending"
              }</p>
            ) : <p>No accessible EOL test recorded since receipt.</p>)}
            {retest.isSuccess && retest.data && !linkedToReturn && (
              <p className="text-muted-foreground">The latest EOL test is not linked to this return. Record a retest here before shipment.</p>
            )}
            {shipmentRecord.isPending && <p>Loading return shipment…</p>}
            {shipmentRecord.isError && (
              <p role="alert">Return shipment history is unavailable.
                <Button variant="link" onClick={() => void shipmentRecord.refetch()}>Retry</Button>
              </p>
            )}
            {shipmentRecord.data && (
              <dl className="mt-3 grid grid-cols-2 gap-1">
                <dt>Tracking reference</dt><dd>{shipmentRecord.data.tracking_reference}</dd>
                <dt>Shipped date (UTC)</dt><dd>{shipmentRecord.data.shipped_at.slice(0, 10)}</dd>
                <dt>Repair completed (UTC)</dt><dd>{shipmentRecord.data.repair_completed_at.slice(0, 16).replace("T", " ")}</dd>
              </dl>
            )}
            {closing && shipmentRecord.isSuccess && !shipmentRecord.data && (
              <PermissionGate permission="production.edit">
                <div className="mt-3 space-y-2">
                  <Label htmlFor="return-retest-result">EOL retest result</Label>
                  <Select value={retestResult} onValueChange={(value) => {
                    setRetestResult(value);
                    setRetestRequest(null);
                  }} disabled={recordRetest.isPending}>
                    <SelectTrigger id="return-retest-result"><SelectValue placeholder="Select a result" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PASS">Pass</SelectItem>
                      <SelectItem value="FAIL">Fail</SelectItem>
                      <SelectItem value="INCONCLUSIVE">Inconclusive</SelectItem>
                    </SelectContent>
                  </Select>
                  <Label htmlFor="return-retest-note">Test evidence</Label>
                  <Textarea id="return-retest-note" maxLength={2000} value={retestNote}
                    disabled={recordRetest.isPending}
                    onChange={(event) => { setRetestNote(event.target.value); setRetestRequest(null); }} />
                  {recordRetest.isError && <p role="alert">{recordRetest.error.message}</p>}
                  <Button type="button" variant="outline"
                    disabled={!retestResult || !retestNote.trim() || recordRetest.isPending || shipment.isPending || mutation.isPending}
                    onClick={() => recordRetest.mutate()}>
                    Record EOL retest
                  </Button>
                </div>
              </PermissionGate>
            )}
            {shipmentRecord.isSuccess && !shipmentRecord.data && <PermissionGate permission="production.approve">
              <div className="mt-3 space-y-2">
                <Label htmlFor="return-repair-completed">Repair completed (local time)</Label>
                <Input id="return-repair-completed" type="datetime-local" value={repairCompleted}
                  onChange={(event) => setRepairCompleted(event.target.value)} />
                <Label htmlFor="return-shipment-tracking">Tracking reference</Label>
                <Input id="return-shipment-tracking" value={tracking} maxLength={200}
                  onChange={(event) => setTracking(event.target.value)} />
                {shipment.isError && <p role="alert">{shipment.error.message}</p>}
                <Button type="button" variant="outline"
                  disabled={!approvedTest || !tracking.trim() || mutation.isPending || shipment.isPending || recordRetest.isPending}
                  onClick={() => shipment.mutate()}>
                  Record return shipment
                </Button>
              </div>
            </PermissionGate>}
          </section>
        )}
        {closing && (
          <div className="space-y-2">
            <Label htmlFor="return-disposition">Disposition</Label>
            <Textarea
              id="return-disposition"
              value={disposition}
              maxLength={2000}
              onChange={(event) => setDisposition(event.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending || shipment.isPending || recordRetest.isPending} onClick={onClose}>
            {closed ? "Done" : "Cancel"}
          </Button>
          {!closed && <Button
            disabled={
              mutation.isPending || shipment.isPending || recordRetest.isPending || (receiving && (!receivedDate || (record.requiresSerial && !receivedSerial.trim()))) || (closing && !disposition.trim())
            }
            onClick={() => mutation.mutate()}
          >
            {label}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ReturnReviewRecord = { id: string; code: string; status: string; requiresSerial: boolean; unitId: string | null; receivedDate: string | null };

function TakeComplaint({ id, code }: { id: string; code: string }) {
  const client = useQueryClient();
  const take = useMutation({
    mutationFn: () => takeServiceComplaint({ data: { complaintId: id } }),
    onError: (error) => toast.error(error.message),
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: ["customer_complaints"] }),
      client.invalidateQueries({ queryKey: ["sales_overview"] }),
      client.invalidateQueries({ queryKey: ["department_dashboard", "operations"] }),
      client.invalidateQueries({ queryKey: ["department_dashboard", "service"] }),
      client.invalidateQueries({ queryKey: ["warranty-complaints"] }),
    ]),
  });
  return (
    <Button
      size="sm"
      variant="outline"
      className="ml-2"
      aria-label={`Assign ${code} to me`}
      disabled={take.isPending}
      onClick={() => take.mutate()}
    >
      {take.isPending ? "Assigning…" : "Assign to me"}
    </Button>
  );
}

function ComplaintReview({ record }: { record: Record<string, unknown> }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [revision, setRevision] = useState("");
  const previous = activeComplaintStates.find((state) => state === record.status);
  const update = useMutation({
    mutationFn: (step: { previous: ActiveComplaintState; next: ComplaintAction }) =>
      advanceServiceComplaint({
        data: {
          ...step,
          complaintId: String(record.id),
          updatedAt: revision,
          customerUpdate: step.next === "INVESTIGATING" && step.previous !== "INVESTIGATING" ? "" : note.trim(),
        },
      }),
    onSuccess: (ticket) => {
      setOpen(false);
      setNote("");
      toast.success("Ticket updated · " + ticket.status.replaceAll("_", " "));
    },
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: ["customer_complaints"] }),
      client.invalidateQueries({ queryKey: ["sales_overview"] }),
      client.invalidateQueries({ queryKey: ["department_dashboard", "operations"] }),
      client.invalidateQueries({ queryKey: ["department_dashboard", "service"] }),
      client.invalidateQueries({ queryKey: ["warranty-complaints"] }),
    ]),
  });
  if (!previous || typeof record.updated_at !== "string") return null;
  const stale = revision !== record.updated_at;
  const disabled = stale || update.isPending;
  return (
    <Dialog open={open} onOpenChange={(value) => !update.isPending && setOpen(value)}>
      <Button
        className="ml-2"
        size="sm"
        variant="outline"
        onClick={() => {
          setRevision(String(record.updated_at));
          setNote("");
          update.reset();
          setOpen(true);
        }}
      >
        Review ticket
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Review ticket · {String(record.complaint_code)}</DialogTitle>
        </DialogHeader>
        <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words">
          {String(record.description ?? record.title ?? "")}
        </p>
        {typeof record.customer_visible_update === "string" && (
          <p className="break-words">Last customer update · {record.customer_visible_update}</p>
        )}
        {stale && <p role="alert">Ticket changed. Reopen it to review the latest record.</p>}
        {update.isError && <p role="alert">{update.error.message}</p>}
        {previous === "INVESTIGATING" ? (
          <>
            <label>
              Customer-visible update, question or resolution
              <Textarea
                maxLength={2000}
                value={note}
                disabled={disabled}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Keep internal analysis out of this update."
              />
            </label>
            <Button variant="secondary" disabled={disabled || !note.trim()}
              onClick={() => update.mutate({ previous, next: "INVESTIGATING" })}>
              Save customer update and continue investigating
            </Button>
            <DialogFooter>
              <Button
                disabled={disabled || !note.trim()}
                variant="outline"
                onClick={() => update.mutate({ previous, next: "PENDING_CUSTOMER" })}
              >
                Mark waiting for customer
              </Button>
              <PermissionGate permission="customer_service.approve">
                <Button
                  disabled={disabled || !note.trim()}
                  onClick={() => update.mutate({ previous, next: "CLOSED" })}
                >
                  Approve closure
                </Button>
              </PermissionGate>
            </DialogFooter>
          </>
        ) : (
          <Button disabled={disabled} onClick={() => update.mutate({ previous, next: "INVESTIGATING" })}>
            {previous === "OPEN" ? "Start investigation" : "Resume investigation"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
