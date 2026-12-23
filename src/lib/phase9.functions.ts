import { activeComplaintStates, canAdvanceComplaint } from "./service-complaint";
import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { phase9WritePermissions, type Phase9Table } from "@/lib/phase9-permissions";

export const savePhase9Record = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { table: Phase9Table; id?: string; payload: Record<string, unknown> }) => input,
  )
  .handler(async ({ data, context }) => {
    if (typeof data.table !== "string" || !Object.hasOwn(phase9WritePermissions, data.table)) {
      throw new Error("Select a supported record type.");
    }
    if (
      data.id !== undefined &&
      ["customer_complaints", "customer_warranty_claims", "customer_returns"].includes(data.table)
    ) {
      throw new Error("Use the dedicated service workflow to change an existing record.");
    }
    const { data: allowed, error: accessError } = await context.supabase.rpc("has_permission", {
      _user_id: context.userId,
      _permission_key: phase9WritePermissions[data.table],
    });
    if (accessError || !allowed)
      throw new Error("You do not have permission to manage this record.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let payload = data.payload;
    if (data.table === "customer_complaints" && !data.id) {
      const { title, description, severity, response_due_date, closure_due_date, dispatch_id, production_unit_id } =
        payload;
      if (
        typeof title !== "string" ||
        !title.trim() ||
        typeof description !== "string" ||
        !description.trim() ||
        !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(String(severity))
      ) {
        throw new Error("Enter a complaint title, description and severity.");
      }
      if (
        typeof response_due_date === "string" &&
        typeof closure_due_date === "string" &&
        closure_due_date < response_due_date
      ) {
        throw new Error("Closure due date must be on or after the response due date.");
      }
      const dispatchId = typeof dispatch_id === "string" ? dispatch_id.trim() : dispatch_id;
      const dispatchKey = z.string().uuid().nullish().safeParse(dispatchId === "" ? null : dispatchId);
      if (!dispatchKey.success) throw new Error("Enter a valid dispatch ID.");
      let customerId: string | null = null;
      if (dispatchKey.data) {
        const { data: dispatch, error: dispatchError } = await context.supabase
          .from("production_dispatches")
          .select("customer_id,status")
          .eq("id", dispatchKey.data)
          .maybeSingle();
        if (dispatchError || dispatch?.status !== "DISPATCHED")
          throw new Error("Select an accessible completed dispatch.");
        customerId = dispatch.customer_id;
      }
      let unitId: string | null = null;
      if (production_unit_id) {
        const unit = z.string().uuid().safeParse(production_unit_id);
        if (!unit.success || !dispatchKey.data) {
          throw new Error("Select a shipped unit from the selected dispatch.");
        }
        const { data: line, error: lineError } = await context.supabase
          .from("production_dispatch_units")
          .select("production_unit_id,unit:production_units!inner(id)")
          .eq("dispatch_id", dispatchKey.data)
          .eq("production_unit_id", unit.data)
          .maybeSingle();
        if (lineError || !line) throw new Error("Select an accessible shipped unit from the selected dispatch.");
        unitId = line.production_unit_id;
      }
      payload = {
        title: title.trim(),
        description: description.trim(),
        severity,
        response_due_date,
        closure_due_date,
        dispatch_id: dispatchKey.data ?? null,
        customer_id: customerId,
        production_unit_id: unitId,
      };
    }
    if (data.table === "customer_warranty_claims" && !data.id) {
      const { claim_summary, complaint_id } = payload;
      if (typeof claim_summary !== "string" || !claim_summary.trim())
        throw new Error("Enter a claim summary.");
      let source: { customer_id: string | null; production_unit_id: string | null } | null = null;
      if (complaint_id) {
        if (typeof complaint_id !== "string") throw new Error("Select an accessible complaint.");
        const { data: complaint, error: readError } = await context.supabase
          .from("customer_complaints")
          .select("customer_id,production_unit_id,status")
          .eq("id", complaint_id)
          .maybeSingle();
        if (readError || !complaint) throw new Error("Select an accessible complaint.");
        if (complaint.status === "CLOSED")
          throw new Error("Select an active complaint for follow-up work.");
        source = complaint;
      }
      payload = {
        claim_summary: claim_summary.trim(),
        complaint_id: complaint_id || null,
        customer_id: source?.customer_id ?? null,
        production_unit_id: source?.production_unit_id ?? null,
      };
    }
    if (data.table === "customer_returns" && !data.id) {
      const { return_reason, received_date } = payload;
      const complaintId = z.string().uuid().nullish().parse(payload.complaint_id);
      const warrantyId = z.string().uuid().nullish().parse(payload.warranty_claim_id);
      let claim: {
        complaint_id: string | null;
        customer_id: string | null;
        production_unit_id: string | null;
      } | null = null;
      if (warrantyId) {
        const { data: found, error } = await context.supabase
          .from("customer_warranty_claims")
          .select("complaint_id,customer_id,production_unit_id")
          .eq("id", warrantyId)
          .maybeSingle();
        if (error || !found) throw new Error("Select an accessible warranty claim.");
        if (complaintId && complaintId !== found.complaint_id)
          throw new Error("The claim must belong to the selected complaint.");
        claim = found;
      }
      const linkedComplaintId = complaintId ?? claim?.complaint_id ?? null;
      let complaint: { customer_id: string | null; production_unit_id: string | null } | null =
        null;
      if (linkedComplaintId) {
        const { data: found, error } = await context.supabase
          .from("customer_complaints")
          .select("customer_id,production_unit_id,status")
          .eq("id", linkedComplaintId)
          .maybeSingle();
        if (error || !found) throw new Error("The linked complaint is not accessible.");
        if (found.status === "CLOSED")
          throw new Error("Select an active complaint for follow-up work.");
        complaint = found;
      }
      if (
        (claim?.customer_id &&
          complaint?.customer_id &&
          claim.customer_id !== complaint.customer_id) ||
        (claim?.production_unit_id &&
          complaint?.production_unit_id &&
          claim.production_unit_id !== complaint.production_unit_id)
      ) {
        throw new Error("The warranty claim and complaint identify different customers or units.");
      }
      const linkedUnitId = claim?.production_unit_id ?? complaint?.production_unit_id ?? null;
      if (linkedUnitId && received_date) {
        throw new Error("Register the return first, then confirm the returned serial when recording receipt.");
      }
      payload = {
        complaint_id: linkedComplaintId,
        warranty_claim_id: warrantyId ?? null,
        return_reason,
        received_date,
        status: received_date ? "RECEIVED" : "EXPECTED",
        customer_id: claim?.customer_id ?? complaint?.customer_id ?? null,
        production_unit_id: linkedUnitId,
      };
    }
    const query = data.id
      ? (supabaseAdmin.from(data.table) as any).update(data.payload).eq("id", data.id)
      : (supabaseAdmin.from(data.table) as any).insert({ ...payload, created_by: context.userId });
    const { data: saved, error } = await query.select("id").single();
    if (error || !saved) throw new Error(error?.message ?? "Could not save the record.");
    return saved as { id: string };
  });

export const recordWarrantyEligibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        claimId: z.string().uuid(),
        eligibility: z.enum(["IN_WARRANTY", "OUT_OF_WARRANTY"]),
        notes: z.string().trim().min(1).max(2000),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: allowed, error: accessError } = await context.supabase.rpc("has_permission", {
      _user_id: context.userId,
      _permission_key: "customer_service.edit",
    });
    if (accessError || !allowed) throw new Error("Warranty review permission is required.");
    const { data: claim, error } = await context.supabase
      .from("customer_warranty_claims")
      .update({ eligibility_status: data.eligibility, eligibility_notes: data.notes })
      .eq("id", data.claimId)
      .eq("eligibility_status", "REVIEW_REQUIRED")
      .eq("status", "OPEN")
      .select("id")
      .maybeSingle();
    if (error || !claim)
      throw new Error(
        "The open warranty claim could not be updated. Refresh the register before retrying.",
      );
    return claim;
  });

export const advanceCustomerReturn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        returnId: z.string().uuid(),
        step: z.discriminatedUnion("status", [
          z.object({ status: z.literal("RECEIVED"), receivedDate: z.string().date(), serial: z.string().trim().min(1).max(200).optional() }),
          z.object({ status: z.literal("ANALYSIS") }),
          z.object({
            status: z.literal("CLOSED"),
            disposition: z.string().trim().min(1).max(2000),
          }),
        ]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: allowed, error: accessError } = await context.supabase.rpc("has_permission", {
      _user_id: context.userId,
      _permission_key: "customer_service.edit",
    });
    if (accessError || !allowed) throw new Error("Customer Service edit permission is required.");
    const { step } = data;
    const previous = { RECEIVED: "EXPECTED", ANALYSIS: "RECEIVED", CLOSED: "ANALYSIS" }[
      step.status
    ];
    let linkedUnitId: string | null = null;
    if (step.status === "RECEIVED") {
      const { data: record, error } = await context.supabase
        .from("customer_returns")
        .select("production_unit_id,unit:production_units!customer_returns_production_unit_id_fkey(serial_number)")
        .eq("id", data.returnId)
        .eq("status", previous)
        .maybeSingle();
      if (error || !record) throw new Error("The expected return could not be loaded.");
      linkedUnitId = record.production_unit_id;
      if (linkedUnitId && (!record.unit?.serial_number || record.unit.serial_number !== step.serial)) {
        throw new Error("Confirm the exact shipped serial before recording receipt.");
      }
    }
    const update = context.supabase
      .from("customer_returns")
      .update({
        status: step.status,
        ...(step.status === "RECEIVED" ? { received_date: step.receivedDate } : {}),
        ...(step.status === "CLOSED" ? { disposition: step.disposition } : {}),
      })
      .eq("id", data.returnId)
      .eq("status", previous);
    const guardedUpdate = step.status !== "RECEIVED" ? update : linkedUnitId
      ? update.eq("production_unit_id", linkedUnitId) : update.is("production_unit_id", null);
    const { data: saved, error } = await guardedUpdate
      .select("id,status")
      .maybeSingle();
    if (error || !saved)
      throw new Error(
        "The return could not be updated. Refresh the register and check its status.",
      );
    return saved;
  });

export const recordCustomerReturnShipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({
    returnId: z.string().uuid(),
    eolTestId: z.string().uuid(),
    repairCompletedAt: z.string().datetime(),
    tracking: z.string().trim().min(1).max(200),
  }).parse(data))
  .handler(async ({ data, context }) => {
    // The pending shipment RPC enforces both permissions and pins the approved test atomically.
    const client = context.supabase as unknown as {
      rpc(name: "record_customer_return_shipment", args: {
        p_return: string; p_eol_test: string; p_repair_completed_at: string; p_tracking: string;
      }): PromiseLike<{ data: string | null; error: { code?: string; message: string } | null }>;
    };
    const { data: id, error } = await client.rpc("record_customer_return_shipment", {
      p_return: data.returnId,
      p_eol_test: data.eolTestId,
      p_repair_completed_at: data.repairCompletedAt,
      p_tracking: data.tracking,
    });
    if (error?.code === "PGRST202") throw new Error("Return shipment recording is unavailable on this environment.");
    if (error || !id) throw new Error(error?.message ?? "Shipment recording could not be confirmed.");
    return { id };
  });

export const readCustomerReturnShipment = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ returnId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    type Shipment = { tracking_reference: string; shipped_at: string; repair_completed_at: string };
    // The pending table grants read access through the existing Service and return scope.
    const client = context.supabase as unknown as {
      from(name: "customer_return_shipments"): {
        select(columns: string): { eq(column: string, value: string): {
          maybeSingle(): PromiseLike<{ data: Shipment | null; error: { message: string } | null }>;
        } };
      };
    };
    const { data: shipment, error } = await client.from("customer_return_shipments")
      .select("tracking_reference,shipped_at,repair_completed_at")
      .eq("return_id", data.returnId)
      .maybeSingle();
    if (error) throw new Error("Return shipment history is unavailable in this environment.");
    return shipment;
  });

export const takeServiceComplaint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ complaintId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    for (const permission of ["customer_service.edit", "customer_service.approve"]) {
      const { data: allowed, error } = await context.supabase.rpc("has_permission", {
        _user_id: context.userId,
        _permission_key: permission,
      });
      if (error || !allowed) throw new Error("Service ownership permission is required.");
    }
    const { data: ticket, error } = await context.supabase
      .from("customer_complaints")
      .update({ owner_user_id: context.userId })
      .eq("id", data.complaintId)
      .in("status", [...activeComplaintStates])
      .is("owner_user_id", null)
      .select("id,owner_user_id")
      .maybeSingle();
    if (error || !ticket || ticket.owner_user_id !== context.userId)
      throw new Error("Assignment could not be confirmed. Check the refreshed ticket.");
    return ticket;
  });

export const advanceServiceComplaint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      complaintId: z.string().uuid(),
      updatedAt: z.string().datetime({ offset: true }),
      previous: z.enum(activeComplaintStates),
      next: z.enum(["INVESTIGATING", "PENDING_CUSTOMER", "CLOSED"]),
      customerUpdate: z.string().trim().max(2000),
    }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const progress = data.previous === "INVESTIGATING" && data.next === "INVESTIGATING";
    if (!progress && !canAdvanceComplaint(data.previous, data.next))
      throw new Error("Check the ticket stage before continuing.");
    const note = data.customerUpdate.trim();
    if ((progress || data.next !== "INVESTIGATING") && !note)
      throw new Error("Enter a customer-visible update, question or resolution.");
    const permissions = ["customer_service.edit"];
    if (data.next === "CLOSED") permissions.push("customer_service.approve");
    for (const permission of permissions) {
      const { data: allowed, error } = await context.supabase.rpc("has_permission", {
        _user_id: context.userId,
        _permission_key: permission,
      });
      if (error || !allowed) throw new Error("Service permission is required for this action.");
    }
    if (data.next === "CLOSED") {
      const [returns, claims] = await Promise.all([
        context.supabase.from("customer_returns").select("id")
          .eq("complaint_id", data.complaintId).neq("status", "CLOSED").limit(1),
        context.supabase.from("customer_warranty_claims").select("id")
          .eq("complaint_id", data.complaintId).eq("eligibility_status", "REVIEW_REQUIRED").limit(1),
      ]);
      if (returns.error || claims.error || !returns.data || !claims.data)
        throw new Error("Could not verify linked service records.");
      if (returns.data.length || claims.data.length)
        throw new Error("Complete the linked return or warranty review before closure.");
    }
    const { data: ticket, error } = await context.supabase
      .from("customer_complaints")
      .update({
        status: data.next,
        ...(!progress && data.next === "INVESTIGATING" ? {} : { customer_visible_update: note }),
      })
      .eq("id", data.complaintId)
      .eq("status", data.previous)
      .eq("owner_user_id", context.userId)
      .eq("updated_at", data.updatedAt)
      .select("id,status,customer_visible_update")
      .maybeSingle();
    if (error || !ticket || ticket.status !== data.next)
      throw new Error("Ticket changed or is no longer assigned to you. Refresh before retrying.");
    if (progress && (ticket.id !== data.complaintId || ticket.customer_visible_update !== note))
      throw new Error("Customer update could not be confirmed. Refresh the ticket before retrying.");
    return ticket;
  });
