import { requireUnitResult } from "./shop-floor";
import { productionWriteError } from "./dispatch-readback";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireProductionAccess(context: { supabase: any; userId: string }, permission: "production.edit" | "production.approve") {
  const { data: admin } = await context.supabase.rpc("has_role", { _uid: context.userId, _role_name: "admin" });
  if (admin) return;
  const { data: allowed, error } = await context.supabase.rpc("has_permission", { _user_id: context.userId, _permission_key: permission });
  if (error || !allowed) throw new Error("You do not have permission to perform this production action.");
}

export const createPhase7WorkOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { projectId?: string | null; bomId: string; routeId?: string | null; productName: string; productVariant?: string | null; quantityPlanned: number; plannedStartDate?: string | null; plannedCompletionDate?: string | null; priority: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.edit");
    if (!data.bomId || !data.productName.trim() || !Number.isFinite(data.quantityPlanned) || data.quantityPlanned <= 0) throw new Error("Select a BOM and enter a product name with a positive planned quantity.");
    const { data: id, error } = await context.supabase.rpc("create_phase7_work_order", {
      _project_id: data.projectId ?? "", _bom_id: data.bomId, _route_id: data.routeId ?? "",
      _product_name: data.productName.trim(), _product_variant: data.productVariant?.trim() || "",
      _quantity_planned: data.quantityPlanned, _planned_start_date: data.plannedStartDate ?? "",
      _planned_completion_date: data.plannedCompletionDate ?? "", _priority: data.priority, _notes: data.notes?.trim() || "",
    });
    if (error || !id) throw new Error(error?.message || "Could not create the work order.");
    return id as string;
  });

export const transitionPhase7WorkOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { workOrderId: string; status: string; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, ["RELEASED", "COMPLETED"].includes(data.status) ? "production.approve" : "production.edit");
    const { error } = await context.supabase.rpc("transition_phase7_work_order", { _work_order_id: data.workOrderId, _status: data.status, _notes: data.notes?.trim() || undefined });
    if (error) throw new Error(error.message || "Could not update the work order.");
  });

export const recordPhase7UnitExecution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { workOrderId: string; unitId: string; routeStepId?: string | null; status: "STARTED" | "COMPLETED" | "HOLD" | "REWORK"; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.edit");
    requireUnitResult("execution", data.status);
    if (!data.routeStepId) throw new Error("An active route step is required.");
    const { data: id, error } = await context.supabase.rpc("record_phase7_unit_execution", {
      _work_order_id: data.workOrderId, _production_unit_id: data.unitId, _route_step_id: data.routeStepId ?? "",
      _status: data.status, _notes: data.notes?.trim() || undefined,
    });
    if (error || !id) throw new Error(error?.message || "Could not record shop-floor execution.");
    return id as string;
  });

export const recordPhase7UnitInspection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { workOrderId: string; unitId: string; routeStepId?: string | null; result: "PASS" | "HOLD" | "FAIL" | "REWORK"; findings?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.edit");
    requireUnitResult("inspection", data.result);
    if (!data.routeStepId) throw new Error("An active route step is required.");
    const { data: id, error } = await context.supabase.rpc("record_phase7_unit_inspection", {
      _work_order_id: data.workOrderId, _production_unit_id: data.unitId, _route_step_id: data.routeStepId ?? "",
      _result: data.result, _findings: data.findings?.trim() || undefined,
    });
    if (error || !id) throw new Error(error?.message || "Could not record the in-process inspection.");
    return id as string;
  });

export const recordPhase7UnitTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { workOrderId: string; unitId: string; testType: string; hardware?: string; firmware?: string; result: "PASS" | "FAIL" | "INCONCLUSIVE"; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.edit");
    if (!data.testType.trim()) throw new Error("Enter the test type.");
    requireUnitResult("test", data.result);
    const hw = data.hardware?.trim() || "";
    const fw = data.firmware?.trim() || "";
    if (hw || fw) {
      if (data.testType.trim().toUpperCase() !== "EOL" || hw.length > 120 || fw.length > 120)
        throw new Error("Check EOL revision fields.");
      const { data: id, error } = await context.supabase.rpc("record_eol_build", {
        p_order: data.workOrderId, p_unit: data.unitId, p_result: data.result,
        p_notes: data.notes?.trim() || "", p_hw: hw, p_fw: fw,
      });
      if (error?.code === "PGRST202") throw new Error("EOL revision capture is unavailable. Keep your entries and contact the administrator.");
      if (error || !id) throw new Error(error?.message || "Cannot confirm the EOL test.");
      return id;
    }
    const { data: id, error } = await context.supabase.rpc("record_phase7_unit_test", {
      _work_order_id: data.workOrderId, _production_unit_id: data.unitId, _test_type: data.testType.trim(),
      _result: data.result, _notes: data.notes?.trim() || undefined,
    });
    if (error || !id) throw new Error(error?.message || "Could not record the production test.");
    return id as string;
  });

export const dispositionPhase7Ncr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ncrId: string; status: "UNDER_REVIEW" | "REWORK" | "SCRAP" | "CLOSED"; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.approve");
    const { error } = await context.supabase.rpc("disposition_phase7_ncr", { _ncr_id: data.ncrId, _status: data.status, _notes: data.notes?.trim() || undefined });
    if (error) throw new Error(error.message || "Could not disposition the production NCR.");
  });

export const createPhase7PpapPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { workOrderId: string; customerId?: string | null; revision?: string | null; evidenceNotes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.edit");
    const { data: id, error } = await context.supabase.rpc("create_phase7_ppap_package", { _work_order_id: data.workOrderId, _customer_id: data.customerId || undefined, _revision: data.revision?.trim() || "A", _evidence_notes: data.evidenceNotes?.trim() || undefined });
    if (error || !id) throw new Error(productionWriteError(error, "Could not create the PPAP package."));
    return id as string;
  });

export const decidePhase7PpapPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { packageId: string; status: "IN_REVIEW" | "SUBMITTED" | "APPROVED" | "REJECTED"; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.approve");
    const { error } = await context.supabase.rpc("decide_phase7_ppap_package", { _package_id: data.packageId, _status: data.status, _notes: data.notes?.trim() || undefined });
    if (error) throw new Error(productionWriteError(error, "Could not update the PPAP package."));
  });

export const decidePhase7FinishedGoodsRelease = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { unitId: string; status: "RELEASED" | "BLOCKED"; packagingReference?: string | null; notes?: string | null }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.approve");
    if (data.status !== "RELEASED" && data.status !== "BLOCKED") throw new Error("Invalid release decision.");
    if (data.status === "BLOCKED" && !data.notes?.trim()) throw new Error("Enter a reason to block release.");
    const { data: id, error } = await context.supabase.rpc("decide_phase7_finished_goods_release", { _production_unit_id: data.unitId, _status: data.status, _packaging_reference: data.packagingReference?.trim() || undefined, _notes: data.notes?.trim() || undefined });
    if (error || !id) throw new Error(error?.message || "Could not release the finished goods.");
    return id as string;
  });

export const createPhase7Dispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { customerId?: string | null; recipientName?: string | null; carrierName?: string | null; trackingReference?: string | null; notes?: string | null; unitIds: string[] }) => input)
  .handler(async ({ data, context }) => {
    await requireProductionAccess(context, "production.approve");
    if (!data.unitIds.length) throw new Error("Select at least one released unit.");
    const { data: id, error } = await context.supabase.rpc("create_phase7_dispatch", { _customer_id: data.customerId || undefined, _recipient_name: data.recipientName?.trim() || undefined, _carrier_name: data.carrierName?.trim() || undefined, _tracking_reference: data.trackingReference?.trim() || undefined, _notes: data.notes?.trim() || undefined, _unit_ids: data.unitIds });
    if (error || !id) throw new Error(productionWriteError(error, "Could not create the dispatch."));
    return id as string;
  });
