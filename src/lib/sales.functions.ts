import { assignFeasibilityWithReadback, protectedAssignmentInputSchema } from "./feasibility-assignment-save";
import { salesProjectStartAvailability } from "./sales-project-start";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const nullable = (max: number) => z.string().trim().max(max).nullable();
const customerSchema = z.object({ legalName: z.string().trim().min(2).max(240), displayName: nullable(240), customerType: z.enum(["prospect", "customer", "partner", "other"]), industry: nullable(160), primaryEmail: z.string().trim().email().max(254).nullable(), primaryPhone: nullable(64), accountOwnerUserId: z.string().uuid().nullable(), createAnywayReason: nullable(500) });
const contactSchema = z.object({ customerId: z.string().uuid(), fullName: z.string().trim().min(2).max(160), jobTitle: nullable(160), email: z.string().trim().email().max(254).nullable(), phone: nullable(64), mobile: nullable(64), isPrimary: z.boolean() });
const enquirySchema = z.object({ enquiryNumber: z.string().trim().max(64).nullable(), customerId: z.string().uuid().nullable(), contactId: z.string().uuid().nullable(), source: z.enum(["manual", "website", "email", "gmail", "referral", "existing_customer", "marketing", "other"]), enquiryDate: z.string().min(10), requirementSummary: z.string().trim().min(3).max(4000), application: nullable(240), productType: nullable(240), estimatedVolume: nullable(240), expectedTimeline: nullable(240), priority: z.enum(["low", "medium", "high", "urgent"]), salesOwnerUserId: z.string().uuid().nullable(), nextAction: nullable(1000), nextActionDate: z.string().min(10).nullable() });
const opportunitySchema = z.object({ opportunityNumber: z.string().trim().max(64).nullable(), customerId: z.string().uuid(), contactId: z.string().uuid().nullable(), enquiryId: z.string().uuid().nullable(), name: z.string().trim().min(3).max(240), application: nullable(240), productType: nullable(240), primarySalesOwnerUserId: z.string().uuid().nullable(), ndaRequired: z.boolean(), estimatedVolume: nullable(240), targetTimeline: nullable(240), priority: z.enum(["low", "medium", "high", "urgent"]), nextAction: nullable(1000), nextActionDate: z.string().min(10).nullable() });
const ndaSchema = z.object({ opportunityId: z.string().uuid(), status: z.enum(["not_required", "draft", "sent", "signed", "expired", "declined"]), signedByName: nullable(160), signedByEmail: z.string().trim().email().max(254).nullable(), expiryDate: z.string().min(10).nullable(), notes: nullable(4000) });
const feasibilityAssignmentSchema = protectedAssignmentInputSchema;
const commercialSchema = z.object({ requirementId: z.string().uuid(), quotationReference: nullable(160), currency: z.string().trim().min(3).max(8), quotedAmount: z.number().nonnegative().nullable(), status: z.enum(["draft", "internal_review", "sent", "customer_authorized", "declined", "expired"]), authorizationReference: nullable(240), notes: nullable(4000) });
const baselineSchema = z.object({ requirementId: z.string().uuid(), expectedRevisionNumber: z.number().int().positive(), requestKey: z.string().uuid() });
const portalSchema = z.object({ customerId: z.string().uuid(), contactId: z.string().uuid().nullable(), label: z.string().trim().min(2).max(160), expiresAt: z.string().min(10).nullable() });
const handoverSchema = z.object({ baselineId: z.string().uuid(), handoverNotes: nullable(4000) });

async function requireSales(sb: any, userId: string) { const { data, error } = await sb.rpc("has_permission", { _user_id: userId, _permission_key: "sales.manage" }); if (error || !data) throw new Error("You do not have permission to manage sales records."); }
async function logSalesActivity(sb: any, userId: string, entityType: string, entityId: string, action: string, summary: string) { const { error } = await sb.from("activity_log").insert({ actor_user_id: userId, module_key: "sales", entity_type: entityType, entity_id: entityId, action, summary }); if (error) throw new Error(error.message); }

export const createCustomer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => customerSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId); const normalizedName = data.legalName.replace(/\s+/g, " ").trim(); const { data: nameMatches, error: nameError } = await sb.from("customers").select("id,customer_code,legal_name,primary_email,primary_phone").neq("status", "archived").ilike("legal_name", normalizedName).limit(5); const { data: emailMatches, error: emailError } = data.primaryEmail ? await sb.from("customers").select("id,customer_code,legal_name,primary_email,primary_phone").neq("status", "archived").eq("primary_email", data.primaryEmail).limit(5) : { data: [], error: null }; const { data: phoneMatches, error: phoneError } = data.primaryPhone ? await sb.from("customers").select("id,customer_code,legal_name,primary_email,primary_phone").neq("status", "archived").eq("primary_phone", data.primaryPhone).limit(5) : { data: [], error: null }; if (nameError || emailError || phoneError) throw new Error("Could not check existing customers."); const matches = [...new Map([...(nameMatches ?? []), ...(emailMatches ?? []), ...(phoneMatches ?? [])].map((item: any) => [item.id, item])).values()]; if (matches.length && !data.createAnywayReason) throw new Error(`Possible existing customer: ${(matches ?? []).map((item: any) => `${item.customer_code} — ${item.legal_name}`).join("; ")}. Use the existing customer or confirm why a new record is needed.`); const { data: customer, error } = await sb.from("customers").insert({ legal_name: normalizedName, display_name: data.displayName, customer_type: data.customerType, industry: data.industry, primary_email: data.primaryEmail, primary_phone: data.primaryPhone, account_owner_user_id: data.accountOwnerUserId, created_by: context.userId }).select("id,customer_code").single(); if (error || !customer) throw new Error(error?.message ?? "Could not create customer."); await logSalesActivity(sb, context.userId, "customer", customer.id, "created", `Created customer: ${customer.customer_code} — ${normalizedName}`); if (data.createAnywayReason) await logSalesActivity(sb, context.userId, "customer", customer.id, "duplicate_override", data.createAnywayReason); return { id: customer.id, customerCode: customer.customer_code }; });
export const createCustomerContact = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => contactSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId); const { data: contact, error } = await sb.from("customer_contacts").insert({ customer_id: data.customerId, full_name: data.fullName, job_title: data.jobTitle, email: data.email, phone: data.phone, mobile: data.mobile, is_primary: data.isPrimary, created_by: context.userId }).select("id").single(); if (error || !contact) throw new Error(error?.message ?? "Could not create customer contact."); await logSalesActivity(sb, context.userId, "customer_contact", contact.id, "created", `Created customer contact: ${data.fullName}`); return { id: contact.id }; });
async function verifySalesCustomer(sb: any, data: { customerId: string | null; contactId: string | null }) {
  if (!data.customerId) {
    if (data.contactId) throw new Error("Select a customer for this contact.");
    return;
  }
  const customer = await sb.from("customers").select("id,status").eq("id", data.customerId).single();
  if (customer.error || customer.data?.id !== data.customerId || customer.data.status === "archived") {
    throw new Error("Customer unavailable. Refresh Sales and select an active customer.");
  }
  if (data.contactId) {
    const contact = await sb.from("customer_contacts").select("customer_id,is_active")
      .eq("id", data.contactId).single();
    if (contact.error || contact.data?.customer_id !== data.customerId || contact.data.is_active !== true) {
      throw new Error("Select an active contact for this customer.");
    }
  }
}

export const createSalesEnquiry = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => enquirySchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId);
  await verifySalesCustomer(sb, data);
  const { data: enquiry, error } = await sb.from("sales_enquiries").insert({ enquiry_number: data.enquiryNumber, customer_id: data.customerId, contact_id: data.contactId, source: data.source, enquiry_date: data.enquiryDate, requirement_summary: data.requirementSummary, application: data.application, product_type: data.productType, estimated_volume: data.estimatedVolume, expected_timeline: data.expectedTimeline, priority: data.priority, sales_owner_user_id: data.salesOwnerUserId, next_action: data.nextAction, next_action_date: data.nextActionDate, created_by: context.userId }).select("id,enquiry_number,requirement_summary").single(); if (error || !enquiry) throw new Error(error?.message ?? "Could not create enquiry.");
  // The insert has committed. A separate activity write must not prompt a second insert.
  let activityConfirmed = false;
  try {
    await logSalesActivity(sb, context.userId, "sales_enquiry", enquiry.id, "created",
      "Created enquiry: " + (enquiry.enquiry_number ?? "auto-numbered"));
    activityConfirmed = true;
  } catch {
    // An interrupted response can mean the event already exists. Reconcile by enquiry ID.
  }
  return {
    id: enquiry.id,
    enquiryNumber: enquiry.enquiry_number,
    activityConfirmed,
    summaryConfirmed: enquiry.requirement_summary === data.requirementSummary,
  };
});
export const createSalesOpportunity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => opportunitySchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId);
  // Recheck the current visible source rows before the existing non-atomic insert.
  await verifySalesCustomer(sb, data);
  if (data.enquiryId) {
    const source = await sb.from("sales_enquiries").select("customer_id,contact_id,status")
      .eq("id", data.enquiryId).single();
    if (source.error || source.data?.customer_id !== data.customerId || source.data.status === "archived" ||
        (data.contactId && source.data.contact_id && source.data.contact_id !== data.contactId)) {
      throw new Error("Refresh Sales and check the source enquiry, customer and contact.");
    }
  }
  const { data: opportunity, error } = await sb.from("sales_opportunities").insert({ opportunity_number: data.opportunityNumber, customer_id: data.customerId, primary_contact_id: data.contactId, enquiry_id: data.enquiryId, name: data.name, application: data.application, product_type: data.productType, primary_sales_owner_user_id: data.primarySalesOwnerUserId, nda_required: data.ndaRequired, estimated_volume: data.estimatedVolume, target_timeline: data.targetTimeline, priority: data.priority, next_action: data.nextAction, next_action_date: data.nextActionDate, created_by: context.userId }).select("id,opportunity_number").single(); if (error || !opportunity) throw new Error(error?.message ?? "Could not create opportunity.");
  let activityConfirmed = false;
  try {
    await logSalesActivity(sb, context.userId, "sales_opportunity", opportunity.id, "created",
      "Created opportunity: " + data.name);
    activityConfirmed = true;
  } catch {
    // The opportunity already exists. Preserve its ID for the specification and audit reconciliation.
  }
  return { id: opportunity.id, opportunityNumber: opportunity.opportunity_number, activityConfirmed };
});
export const saveNdaRecord = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => ndaSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId); const signedAt = data.status === "signed" ? new Date().toISOString() : null; const { data: record, error } = await sb.from("sales_nda_records").upsert({ opportunity_id: data.opportunityId, status: data.status, signed_by_name: data.signedByName, signed_by_email: data.signedByEmail, signed_at: signedAt, expiry_date: data.expiryDate, notes: data.notes, created_by: context.userId }, { onConflict: "opportunity_id" }).select("id").single(); if (error || !record) throw new Error(error?.message ?? "Could not save the NDA record."); await sb.from("sales_opportunities").update({ stage: data.status === "signed" || data.status === "not_required" ? "requirement_pending" : "nda_pending" }).eq("id", data.opportunityId); await logSalesActivity(sb, context.userId, "sales_nda_record", record.id, "saved", `Updated NDA status: ${data.status}`); return { id: record.id }; });
/**
 * Intentionally unavailable: the accepted compatibility migration removes this
 * legacy multi-call path instead of redirecting it to an unaccepted RPC. New
 * requirement creation stays exclusively behind createSalesBoundCustomerRequirement.
 */
export const createCustomerRequirement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(() => {
    throw new Error("Legacy customer requirement creation is retired. Use the protected source-bound requirement flow after database acceptance.");
  });
export const assignFeasibilityReview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => feasibilityAssignmentSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId); return assignFeasibilityWithReadback(sb, data); });
/**
 * Intentionally unavailable: the deployed commercial writer is a non-atomic upsert
 * without source locks, expected-version checks, immutable audit, or replay receipts.
 * The pending protected contract replaces it after isolated caller-authenticated
 * acceptance; this facade must never silently fall back to direct table writes.
 */
export const saveCommercialRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => commercialSchema.parse(data))
  .handler(({ data, context }) => {
    void data;
    void context;
    throw new Error("Commercial authorization save is unavailable until the pending protected, replay-safe commercial contract passes real isolated caller-authenticated acceptance.");
  });
/**
 * Deliberately fail-closed: the applied feasibility table cannot bind a terminal
 * verdict to an immutable requirement revision, and no replay-safe baseline
 * receipt exists. A baseline must not be created until that separate contract
 * is accepted through real caller-authenticated isolated evidence.
 */
export const createRequirementBaseline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => baselineSchema.parse(data))
  .handler(async ({ data, context }) => {
    void data;
    void context;
    throw new Error("Baseline approval is unavailable until the pending revision-bound, replay-safe approval contract passes real isolated caller-authenticated acceptance.");
  });
export const createCustomerPortalAccess = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((data) => portalSchema.parse(data)).handler(async ({ data, context }) => { const sb = context.supabase as any; await requireSales(sb, context.userId); const { data: portal, error } = await sb.from("customer_portal_access").insert({ customer_id: data.customerId, contact_id: data.contactId, label: data.label, expires_at: data.expiresAt, created_by: context.userId }).select("id,access_token").single(); if (error || !portal) throw new Error(error?.message ?? "Could not create portal access."); await logSalesActivity(sb, context.userId, "customer_portal_access", portal.id, "created", `Created customer portal access: ${data.label}`); return { id: portal.id, token: portal.access_token }; });
/**
 * Separate client writes cannot atomically authorize project start. Keep the
 * authenticated facade closed until the source-bound server transaction and
 * caller acceptance cover client approval, baseline lock, decision and replay.
 */
export const initiateSalesHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => handoverSchema.parse(data))
  .handler(async ({ data, context }) => {
    await requireSales(context.supabase, context.userId);
    void data;
    throw new Error(salesProjectStartAvailability.reason);
  });
export const linkEnquiryCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    enquiryId: z.string().uuid(),
    customerId: z.string().uuid(),
    updatedAt: z.string().datetime({ offset: true }),
  }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await requireSales(sb, context.userId);
    const customer = await sb.from("customers").select("id,status,is_sample").eq("id", data.customerId).single();
    if (customer.error || customer.data?.id !== data.customerId || customer.data.is_sample || customer.data.status !== "active")
      throw new Error("Select an active non-sample customer.");
    const existing = await sb.from("sales_opportunities").select("id").eq("enquiry_id", data.enquiryId).limit(1);
    if (existing.error || !existing.data || existing.data.length)
      throw new Error("Check existing proposals before linking this enquiry.");
    const { data: saved, error } = await sb.from("sales_enquiries")
      .update({ customer_id: data.customerId })
      .eq("id", data.enquiryId).eq("updated_at", data.updatedAt).eq("status", "draft")
      .is("customer_id", null).is("contact_id", null)
      .select("id,customer_id").maybeSingle();
    if (error || saved?.id !== data.enquiryId || saved.customer_id !== data.customerId)
      throw new Error("Customer link could not be confirmed. Refresh and check the draft.");
    try {
      await logSalesActivity(sb, context.userId, "sales_enquiry", saved.id, "customer_linked",
        "Linked customer " + data.customerId);
      return { activityConfirmed: true };
    } catch {
      return { activityConfirmed: false };
    }
  });


// A draft enquiry may be revised before a proposal is linked. Existing proposal
// specifications remain independent and must never be rewritten through this action.
export const reviseDraftEnquiry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({
    enquiryId: z.string().uuid(),
    updatedAt: z.string().datetime({ offset: true }),
    requirementSummary: z.string().trim().min(3).max(4000),
  }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await requireSales(sb, context.userId);
    const proposals = await sb.from("sales_opportunities").select("id").eq("enquiry_id", data.enquiryId).limit(1);
    if (proposals.error || !proposals.data || proposals.data.length)
      throw new Error("This enquiry has a proposal or its links could not be checked.");
    const result = await sb.from("sales_enquiries")
      .update({ requirement_summary: data.requirementSummary })
      .eq("id", data.enquiryId).eq("updated_at", data.updatedAt).eq("status", "draft")
      .select("id,requirement_summary").maybeSingle();
    if (result.error || result.data?.id !== data.enquiryId ||
        result.data.requirement_summary !== data.requirementSummary)
      throw new Error("The draft changed or the update could not be confirmed. Refresh before retrying.");
    try {
      await logSalesActivity(sb, context.userId, "sales_enquiry", data.enquiryId, "requirements_revised", "Draft enquiry requirements revised");
      return { activityConfirmed: true };
    } catch {
      return { activityConfirmed: false };
    }
  });
