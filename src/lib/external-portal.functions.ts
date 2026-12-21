import { originalIntake, policySchema, type IntakePolicy } from "./intake-policy";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { clientRequirementState, protectedIntakeAvailability } from "./client-requirement-intake";

const tokenInput = z.object({ token: z.string().uuid() });
const responseInput = z.object({ reviewId: z.string().uuid(), reviewUpdatedAt: z.string().datetime({ offset: true }), response: z.string().trim().min(1).max(12000), status: z.enum(["RESPONDED", "CLARIFICATION_REQUIRED"]) });

export const acceptExternalInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => tokenInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: access, error } = await supabaseAdmin.from("external_portal_access").select("id,external_contact_id,is_active,expires_at,invitation_revoked_at").eq("invitation_token", data.token).maybeSingle();
    if (error || !access || !access.is_active || access.invitation_revoked_at || (access.expires_at && new Date(access.expires_at) <= new Date())) throw new Error("This invitation is unavailable.");
    const [{ data: account, error: accountError }, { data: contact, error: contactError }] =
      await Promise.all([
        context.supabase.auth.getUser(),
        supabaseAdmin.from("external_contacts").select("email,user_id")
          .eq("id", access.external_contact_id).maybeSingle(),
      ]);
    const identity = account?.user;
    if (accountError || contactError || !identity?.email_confirmed_at ||
      identity.id !== context.userId || !identity.email || !contact?.email ||
      identity.email.trim().toLowerCase() !== contact.email.trim().toLowerCase() ||
      (contact.user_id && contact.user_id !== context.userId)) {
      throw new Error("Sign in with the verified email address that received this invitation.");
    }

    const link = supabaseAdmin.from("external_contacts")
      .update({ user_id: context.userId, portal_enabled: true, active: true, last_login_at: new Date().toISOString() })
      .eq("id", access.external_contact_id).eq("email", contact.email);
    const { data: linked, error: linkError } = await (contact.user_id
      ? link.eq("user_id", context.userId)
      : link.is("user_id", null)
    ).select("id").maybeSingle();
    if (linkError || !linked) throw new Error("This invitation is unavailable.");
    const { error: acceptedError } = await supabaseAdmin.from("external_portal_access").update({ invitation_accepted_at: new Date().toISOString() }).eq("id", access.id);
    if (acceptedError) throw new Error(acceptedError.message);
    return { ok: true };
  });

export const getExternalPortal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: contact, error } = await context.supabase.from("external_contacts").select("id,full_name,external_party_id,external_parties(display_name)").eq("user_id", context.userId).eq("active", true).eq("portal_enabled", true).maybeSingle();
    if (error || !contact) throw new Error("External portal access is not active.");
    const results = await Promise.all([
      context.supabase.from("external_share_snapshots").select("id,snapshot_code,source_entity_type,permission,expires_at,share_mode").order("created_at", { ascending: false }),
      context.supabase.from("external_transmittals").select("id,transmittal_number,purpose,status,due_date").order("created_at", { ascending: false }),
      context.supabase.from("external_review_requests").select("id,request_type,revision_reference,status,due_date,response,updated_at").order("created_at", { ascending: false }),
      context.supabase.from("external_upload_requests").select("id,request_code,requested_document,status,due_date").order("created_at", { ascending: false }),
      context.supabase.from("external_data_rooms").select("id,room_code,title,description,expires_at").order("created_at", { ascending: false }),
      context.supabase.from("external_portal_access").select("id,portal_type,access_scope,expires_at,is_active,deactivated_at,invitation_revoked_at").eq("external_contact_id", contact.id).order("created_at", { ascending: false }),
    ]);
    if (results.some((result) => result.error)) {
      throw new Error("The external workspace could not be loaded. Try again.");
    }
    const [{ data: shares }, { data: transmittals }, { data: reviews },
      { data: uploads }, { data: rooms }, { data: portalAccess }] = results;
    await context.supabase.rpc("external_log_access", { _entity_type: "external_portal", _entity_id: contact.id, _event_type: "PORTAL_OPENED", _metadata: {} });
    const access = (portalAccess ?? []).find((item: any) => item.portal_type === "CLIENT_REQUIREMENTS");
    const requirementAccess = access ? {
      state: clientRequirementState({ isActive: access.is_active && !access.deactivated_at, revokedAt: access.invitation_revoked_at, expiresAt: access.expires_at }),
      accessScope: access.access_scope,
      expiresAt: access.expires_at,
    } : { state: "NO_ACCESS" as const, accessScope: null, expiresAt: null };
    let intakePolicy: IntakePolicy | null = null;
    if (requirementAccess.state === "ACTIVE") {
      const scope = z.object({
        opportunityIds: z.array(z.string().uuid()).length(1),
        customerIds: z.array(z.string().uuid()).length(1),
      }).safeParse(requirementAccess.accessScope);
      if (scope.success) {
        try {
          const result = await context.supabase.rpc("client_intake_groups" as never, {
            p_opportunity_id: scope.data.opportunityIds[0],
            p_customer_id: scope.data.customerIds[0],
          } as never);
          if (result.error?.code === "PGRST202") intakePolicy = originalIntake;
          else if (!result.error) intakePolicy = policySchema.parse(result.data);
        } catch {
          // Keep unrelated shares available, but do not guess a denied or invalid configuration.
          intakePolicy = null;
        }
      }
    }
    return { intakePolicy, name: contact.full_name, party: (contact.external_parties as unknown as { display_name?: string } | null)?.display_name ?? "External partner", shares: shares ?? [], transmittals: transmittals ?? [], reviews: reviews ?? [], uploadRequests: uploads ?? [], rooms: rooms ?? [], requirementAccess, protectedIntakeAvailability };
  });

export const respondToExternalReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => responseInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: saved, error } = await context.supabase
      .from("external_review_requests")
      .update({ response: data.response, status: data.status, responded_at: new Date().toISOString() })
      .eq("id", data.reviewId)
      .eq("updated_at", data.reviewUpdatedAt)
      .in("status", ["OPEN", "VIEWED", "IN_PROGRESS", "CLARIFICATION_REQUIRED", "RESPONDED", "OVERDUE"])
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!saved) throw new Error("The review changed, closed, or is no longer accessible. Refresh the request before replying.");
    await context.supabase.rpc("external_log_access", { _entity_type: "external_review_request", _entity_id: data.reviewId, _event_type: "RESPONSE_SUBMITTED", _metadata: { status: data.status } });
    return { ok: true };
  });
