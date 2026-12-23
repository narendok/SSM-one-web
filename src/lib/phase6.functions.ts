import { canQuote, quotationInput } from "./quotation-input";
import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requirePermission(context: { supabase: any; userId: string }, permission: string) {
  const { data: allowed, error } = await context.supabase.rpc("has_permission", { _user_id: context.userId, _permission_key: permission });
  if (error || !allowed) throw new Error("You do not have permission to perform this action.");
}

export const createPurchaseRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {
    source_type: string; project_id?: string | null; required_date?: string | null; urgency: string; urgency_reason?: string | null;
    delay_impact?: string | null; notes?: string | null; items: { component_id?: string | null; mpn?: string | null; description?: string | null; required_quantity: number; unit?: string; target_unit_cost?: number | null }[];
  }) => input)
  .handler(async ({ data, context }) => {
    if (!data.items.length || data.items.some((item) => !Number.isFinite(item.required_quantity) || item.required_quantity <= 0)) throw new Error("Add at least one line with a quantity greater than zero.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: number, error: numberError }, { data: purchaseDepartment }] = await Promise.all([
      supabaseAdmin.rpc("next_business_number", { _entity_type: "purchase_request", _department_code: "PUR/PD" }),
      supabaseAdmin.from("departments").select("id").in("code", ["PROC", "PUR", "PD", "PUR/PD"]).eq("is_active", true).limit(1).maybeSingle(),
    ]);
    if (numberError || !number) throw new Error("Could not generate the purchase request number.");
    const { data: request, error } = await supabaseAdmin.from("purchase_requests").insert({
      request_number: number, source_type: data.source_type, project_id: data.project_id ?? null, department_id: purchaseDepartment?.id ?? null,
      requester_id: context.userId, required_date: data.required_date ?? null, urgency: data.urgency, urgency_reason: data.urgency_reason ?? null,
      delay_impact: data.delay_impact ?? null, notes: data.notes ?? null,
    }).select("id,request_number").single();
    if (error || !request) throw new Error("Could not create the purchase request.");
    const { error: linesError } = await supabaseAdmin.from("purchase_request_items").insert(data.items.map((item) => ({
      purchase_request_id: request.id, component_id: item.component_id ?? null, mpn: item.mpn ?? null, description: item.description ?? null,
      required_quantity: item.required_quantity, shortage_quantity: null, unit: item.unit || "EA", target_unit_cost: item.target_unit_cost ?? null,
    })));
    if (linesError) throw new Error("The request was created but its lines could not be saved.");
    await supabaseAdmin.from("activity_log").insert({ actor_user_id: context.userId, module_key: "procurement", entity_type: "purchase_request", entity_id: request.id, action: "created", summary: `Created purchase request ${request.request_number}` });
    return request;
  });

export const createExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { project_id?: string | null; department_id?: string | null; category: string; description: string; amount: number; is_rd: boolean }) => input)
  .handler(async ({ data, context }) => {
    if (!data.category.trim() || !data.description.trim() || !Number.isFinite(data.amount) || data.amount <= 0) throw new Error("Enter a category, description, and valid amount.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: number, error: numberError } = await supabaseAdmin.rpc("next_business_number", { _entity_type: "expense", _department_code: "FIN" });
    if (numberError || !number) throw new Error("Could not generate the expense number.");
    const { data: expense, error } = await supabaseAdmin.from("quick_expenses").insert({ expense_number: number, requester_id: context.userId, project_id: data.project_id ?? null, department_id: data.department_id ?? null, category: data.category.trim(), description: data.description.trim(), amount: data.amount, is_rd: data.is_rd }).select("id,expense_number").single();
    if (error || !expense) throw new Error("Could not submit the expense.");
    return expense;
  });

export const updateIncomingInspection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    id: z.string().uuid(),
    status: z.enum(["ACCEPTED", "HOLD", "REJECTED"]),
    sample: z.object({
      inspected: z.number().int().positive().max(2147483647),
      defective: z.number().int().nonnegative(),
    }).refine(value => value.defective <= value.inspected).optional(),
    expected: z.string().datetime({ offset: true }),
    findings: z.string().trim().max(2000).nullish(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await requirePermission(context, "quality.edit");
    if (data.status === "REJECTED" && !data.findings?.trim()) {
      throw new Error("Enter the observed defect before rejecting this lot.");
    }
    const { data: visible, error: accessError } = await context.supabase.from("incoming_inspections")
      .select("id").eq("id", data.id).maybeSingle();
    if (accessError || visible?.id !== data.id) throw new Error("Inspection unavailable. Refresh the queue.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).rpc("record_iqc_disposition", {
      p_inspected: data.sample?.inspected ?? null, p_defective: data.sample?.defective ?? null,
      p_actor: context.userId, p_id: data.id, p_expected: data.expected,
      p_status: data.status, p_findings: data.findings || null,
    });
    if (error?.code === "P0004") throw new Error("This inspection changed. Review the refreshed decision before retrying.");
    if (error?.code === "42501") {
      throw new Error("The inspection service denied this decision. Ask the portal administrator to verify Quality access.");
    }
    if (error) throw new Error("Could not record the incoming-inspection decision.");
    const { data: saved, error: readError } = await context.supabase.from("incoming_inspections")
      .select("id,status,findings,disposition_at,disposition_by")
      .eq("id", data.id)
      .maybeSingle();
    if (readError || !saved?.disposition_at || saved.disposition_by !== context.userId || saved.status !== data.status ||
      (saved.findings?.trim() || null) !== (data.findings || null)) {
      throw new Error("The inspection decision could not be confirmed. Refresh the lot before retrying.");
    }
    return saved;
  });

type Phase6ReviewType = "purchase_request" | "quotation" | "delivery_revision" | "rtv" | "expense" | "payment_milestone";

export const reviewPhase6Record = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { recordType: Phase6ReviewType; recordId: string; decision: string; notes?: string | null; paymentReference?: string }) => input)
  .handler(async ({ data, context }) => {
    if (data.recordType === "quotation") throw new Error("Use the supplier recommendation and lead approval flow.");
    const permission = data.recordType === "expense" || data.recordType === "payment_milestone" ? "finance.edit" : data.recordType === "rtv" ? "quality.edit" : "procurement.edit";
    await requirePermission(context, permission);
    let decisionNotes = data.notes ?? undefined;
    if (data.recordType === "payment_milestone" && !["APPROVED","BLOCKED","PAID","CANCELLED"].includes(data.decision)) {
      throw new Error("Unknown payment decision.");
    }
    if (data.recordType === "payment_milestone" && data.decision === "PAID") {
      const reference = z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/).safeParse(data.paymentReference);
      if (!reference.success) throw new Error("Enter the UTR or payment reference.");
      decisionNotes = ["Payment reference: " + reference.data, data.notes?.trim()].filter(Boolean).join("\n");
      const { data: milestone, error: readError } = await context.supabase
        .from("payment_milestones").select("status,approved_by,approved_at").eq("id", data.recordId).maybeSingle();
      if (readError || milestone?.status !== "APPROVED" || !milestone.approved_by || !milestone.approved_at || !Number.isFinite(Date.parse(milestone.approved_at))) {
        throw new Error("Only an approved payment milestone can be marked paid.");
      }
    }
    const { error } = await context.supabase.rpc("review_phase6_record", {
      _record_type: data.recordType,
      _record_id: data.recordId,
      _decision: data.decision,
      _notes: decisionNotes,
    });
    if (error) throw new Error("Could not record this decision.");
    if (data.recordType === "payment_milestone") {
      const { data: saved, error: readError } = await context.supabase
        .from("payment_milestones").select("status,approval_notes").eq("id", data.recordId).maybeSingle();
      if (readError || saved?.status !== data.decision) {
        throw new Error("The milestone decision could not be confirmed. Refresh the milestone before retrying.");
      }
      if (data.decision === "PAID" && saved.approval_notes?.split(/\r?\n/)[0] !== decisionNotes?.split("\n")[0]) {
        throw new Error("Milestone is marked paid, but the payment reference could not be confirmed. Reconcile the record before any further payment.");
      }
    }
  });

// RLS reads above each write and after commit use the caller's authenticated client.
async function saveSourcing(actor:string, request:string, kind:"RFQ"|"QUOTE", payload:object){
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const rpc=supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as (name:"save_supplier_sourcing", args:{
    p_actor:string; p_request:string; p_kind:string; p_payload:object
  })=>Promise<{data:string|null;error:{code:string;message?:string}|null}>;
  const result=await rpc("save_supplier_sourcing",{p_actor:actor,p_request:request,p_kind:kind,p_payload:payload});
  if(result.error?.code==="PGRST202")throw new Error("Supplier sourcing awaits backend activation.");
  if(result.error?.message==="Check the previous save before editing")throw new Error("Check the previous save in the register before editing.");
  return result;
}

export const createRfq = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    requestKey:z.string().uuid(),
    purchaseRequestId: z.string().uuid().nullish(),
    responseDueDate: z.string().date().nullish(),
    terms: z.string().trim().nullish(),
    vendorIds: z.array(z.string().uuid()).min(1).refine(ids => new Set(ids).size === ids.length),
  }).strict())
  .handler(async ({ data, context }) => {
    await requirePermission(context, "procurement.view");
    await requirePermission(context, "procurement.edit");
    let projectId: string | null = null;
    if (data.purchaseRequestId) {
      const { data: request, error } = await context.supabase.from("purchase_requests")
        .select("project_id").eq("id", data.purchaseRequestId).eq("status", "APPROVED").single();
      if (error || !request) throw new Error("Request is no longer approved or accessible.");
      projectId = request.project_id;
    }
    const { count, error: vendorError } = await context.supabase.from("vendors")
      .select("id", { count: "exact", head: true }).in("id", data.vendorIds)
      .eq("is_active", true).eq("supplier_status", "APPROVED");
    if (vendorError || count !== data.vendorIds.length) throw new Error("Recheck approved suppliers before creating an RFQ.");
    const args = {
      _purchase_request_id: data.purchaseRequestId ?? null,
      _project_id: projectId,
      _response_due_date: data.responseDueDate ?? null,
      _terms: data.terms ?? "",
      _vendor_ids: data.vendorIds,
    };
    const { data: id, error } = await saveSourcing(context.userId,data.requestKey,"RFQ",args);
    if (error?.code === "42501") throw new Error("RFQ creation is unavailable with current database permissions.");
    if (error || !id) throw new Error("Could not create the RFQ.");
    const { data: saved, error: readError } = await context.supabase.from("rfqs")
      .select("purchase_request_id,project_id,response_due_date,created_by,rfq_vendors(vendor_id)")
      .eq("id", id).single();
    const invited = new Set(saved?.rfq_vendors?.map(row => row.vendor_id));
    if (readError || !saved || saved.created_by !== context.userId ||
        saved.purchase_request_id !== args._purchase_request_id || saved.project_id !== projectId ||
        saved.response_due_date !== args._response_due_date ||
        invited.size !== data.vendorIds.length || data.vendorIds.some(vendor => !invited.has(vendor))) {
      throw new Error("RFQ saved but its details could not be confirmed. Check the register before retrying.");
    }
    return id as string;
  });

export const createQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(quotationInput)
  .handler(async ({ data, context }) => {
    await requirePermission(context, "procurement.view");
    await requirePermission(context, "procurement.edit");
    const { data: invitation, error: lookupError } = await context.supabase.from("rfq_vendors")
      .select("status,rfqs!inner(status),vendors!inner(is_active,supplier_status)")
      .eq("rfq_id", data.rfqId).eq("vendor_id", data.vendorId).single();
    if (lookupError || !invitation || !canQuote(invitation.rfqs?.status) ||
        !canQuote(invitation.status) || !invitation.vendors?.is_active ||
        invitation.vendors.supplier_status !== "APPROVED") {
      throw new Error("Check the RFQ and supplier invitation before saving.");
    }
    const args = {
      _rfq_id: data.rfqId, _vendor_id: data.vendorId, _currency:data.currency,
      _quoted_at: data.quotedAt ?? null, _valid_until: data.validUntil ?? null,
      _lead_time_days: data.leadTimeDays ?? null, _payment_terms: data.paymentTerms ?? "",
      _items: data.items,
    };
    const { data: id, error } = await saveSourcing(context.userId,data.requestKey,"QUOTE",args);
    if (error?.code === "42501") throw new Error("Quotation creation is unavailable with current database permissions.");
    if (error || !id) throw new Error("Could not record the supplier quotation.");
    const { data: saved, error: readError } = await context.supabase.from("quotations")
      .select("rfq_id,vendor_id,created_by,currency,quotation_items(quantity,unit_price,mpn,description)").eq("id", id).single();
    const prices = (rows: { quantity: number; unit_price: number; mpn?: string | null; description?: string | null }[]) =>
      rows.map(r => JSON.stringify([r.mpn ?? "", r.description ?? "", Number(r.quantity), Number(r.unit_price)])).sort();
    if (readError || !saved || saved.currency !== data.currency || saved.rfq_id !== data.rfqId || saved.vendor_id !== data.vendorId ||
        saved.created_by !== context.userId ||
        JSON.stringify(prices(saved.quotation_items ?? [])) !== JSON.stringify(prices(data.items))) {
      throw new Error("Quotation saved but the supplier or line details could not be confirmed. Check the register before retrying.");
    }
    return id as string;
  });

export const savePhase6Record = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { table: "po_shipments" | "po_delivery_revisions" | "supplier_ncrs" | "rtv_records" | "payment_milestones"; payload: Record<string, unknown> }) => input)
  .handler(async ({ data, context }) => {
    const permission = data.table === "payment_milestones" ? "finance.edit" : data.table === "supplier_ncrs" || data.table === "rtv_records" ? "quality.edit" : "procurement.edit";
    await requirePermission(context, permission);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let payload = data.payload;
    if (data.table === "supplier_ncrs") {
      const manual = z.object({
        ncr_number: z.string().trim().min(1),
        vendor_id: z.string().uuid(),
        issue_summary: z.string().trim().min(1),
        response_due_date: z.string().date().nullish(),
      }).strict().safeParse(data.payload);
      if (!manual.success) throw new Error("Enter the NCR number, supplier and issue. Status and verification are managed separately.");
      const { data: supplier, error } = await context.supabase.from("operational_vendors")
        .select("id").eq("id", manual.data.vendor_id).maybeSingle();
      if (error || !supplier) throw new Error("Select an accessible supplier.");
      payload = { ...manual.data, created_by: context.userId };
    }
    if (data.table === "payment_milestones") {
      const { vendor_id, po_id, milestone_type, amount, due_date, notes } = payload;
      if (typeof milestone_type !== "string" || !milestone_type.trim() || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        throw new Error("Enter a milestone type and an amount greater than zero.");
      }
      let vendorId = vendor_id;
      let currency: string | undefined;
      if (po_id) {
        if (typeof po_id !== "string") throw new Error("Enter a valid purchase order ID.");
        const { data: order, error: orderError } = await context.supabase
          .from("purchase_orders").select("vendor_id,status,currency").eq("id", po_id).maybeSingle();
        if (orderError || !order || order.status === "CANCELLED") {
          throw new Error("Select an accessible purchase order that has not been cancelled.");
        }
        if (vendorId && vendorId !== order.vendor_id) throw new Error("The vendor must match the purchase order.");
        vendorId = order.vendor_id;
        currency = order.currency;
      } else {
        if (typeof vendorId !== "string" || !vendorId) throw new Error("Select an active vendor.");
        const { data: vendor, error: vendorError } = await context.supabase.from("vendors")
          .select("id").eq("id", vendorId).eq("is_active", true).maybeSingle();
        if (vendorError || !vendor) throw new Error("Select an accessible active vendor.");
      }
      payload = { vendor_id: vendorId, po_id: po_id || null, ...(currency ? { currency } : {}), milestone_type: milestone_type.trim(), amount, due_date, notes, requested_by: context.userId };
    }
    const { data: saved, error } = await (supabaseAdmin.from(data.table) as any).insert(payload).select("id").single();
    if (error || !saved) throw new Error("Could not save the record.");
    return saved as { id: string };
  });