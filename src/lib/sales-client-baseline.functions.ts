import { revisionParameter } from "./revision-parameter";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const uuid = z.string().uuid();
const versionInput = z.object({ versionId: uuid });
const timestamp = z.string().datetime({ offset: true });
const fields = z.string().nullable();
const reviewScope = z.object({
  requirementSummary: fields,
  developmentScope: fields,
  powerAndUnits: fields,
  interfaces: fields,
  connectivityAndGnss: fields,
  environmentAndIp: fields,
  requestedStandards: fields,
  exclusions: fields,
  guidedParameters: z.array(revisionParameter),
});
const discussions = z.array(z.object({
  reply: z.string().optional(), repliedAt: timestamp.optional(),
  id: uuid, parameter: z.string(), note: z.string(), askedAt: timestamp, resolvedAt: timestamp.nullable(),
}));

export const replySalesBaseline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => versionInput.extend({
    reviewId: uuid, questionId: uuid, reply: z.string().trim().min(1).max(1000),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const result = await (context.supabase as any).rpc("reply_sales_baseline", {
      p_review: data.reviewId, p_expected_version: data.versionId,
      p_question: data.questionId, p_reply: data.reply,
    });
    if (result.error) throw new Error("Reply unconfirmed. Refresh sign-off before retrying.");
    const saved = discussions.parse(result.data);
    if (!saved.some(item => item.id === data.questionId && item.reply === data.reply))
      throw new Error("Refresh to verify the saved reply.");
    return saved;
  });

export const discussSalesBaseline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => versionInput.extend({
    reviewId: uuid, key: uuid, parameter: z.string().min(1), note: z.string().trim().min(1).max(1000).nullable(),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const result = await (context.supabase as any).rpc("discuss_sales_baseline", {
      p_review: data.reviewId, p_expected_version: data.versionId, p_key: data.key,
      p_parameter: data.parameter, p_note: data.note,
    });
    if (result.error) throw new Error("Question update unconfirmed. Refresh and check this revision.");
    return discussions.parse(result.data);
  });

const clientReviews = z.array(
  z.object({
    id: uuid,
    specification_version_id: uuid,
    specification_reference: z.string(),
    review_scope: reviewScope,
    issued_at: timestamp,
    signed_at: timestamp.nullable(),
    discussions: discussions.optional(),
  }),
);
const recipients = z.array(z.object({ id: uuid, name: z.string(), email: z.string() }));
const statuses = z.array(
  z.object({
    id: uuid,
    contact_id: uuid,
    contact_name: z.string(),
    issued_at: timestamp,
    signed_at: timestamp.nullable(),
    discussions: discussions.optional(),
  }),
);

function isPendingContract(code?: string) {
  return code === "42883" || code === "PGRST202";
}

export const readSalesBaselineReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => versionInput.parse(value))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase.rpc("has_permission", {
      _user_id: context.userId,
      _permission_key: "sales.manage",
    });
    if (error || !allowed) return null;

    const params = { p_version: data.versionId };
    const [contacts, reviews] = await Promise.all([
      (context.supabase as any).rpc("list_sales_baseline_review_recipients", params),
      (context.supabase as any).rpc("read_sales_baseline_review_status", params),
    ]);
    if (isPendingContract(contacts.error?.code) || isPendingContract(reviews.error?.code))
      return null;
    if (contacts.error || reviews.error)
      throw new Error("Client review status could not be loaded.");
    return { recipients: recipients.parse(contacts.data), reviews: statuses.parse(reviews.data) };
  });

export const issueSalesBaselineReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => versionInput.extend({ contactId: uuid }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: id, error } = await (context.supabase as any).rpc(
      "issue_sales_client_baseline_review",
      { p_version: data.versionId, p_contact: data.contactId },
    );
    if (error)
      throw new Error("Could not issue the review. Refresh the revision and client access.");
    return uuid.parse(id);
  });

export const readClientBaselineReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context.supabase as any).rpc(
      "read_sales_client_baseline_reviews",
    );
    if (isPendingContract(error?.code)) return null;
    if (error) throw new Error("Baseline reviews could not be loaded.");
    return clientReviews.parse(data);
  });

export const signClientBaselineReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => versionInput.extend({ reviewId: uuid }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: signedAt, error } = await (context.supabase as any).rpc(
      "sign_sales_client_baseline_review",
      { p_review: data.reviewId, p_expected_version: data.versionId },
    );
    if (error)
      throw new Error("Could not sign this revision. Refresh the review and check your access.");
    return timestamp.parse(signedAt);
  });

const lockScope = z.object({ opportunityId: uuid, versionId: uuid });

export const readSignedBaselineRequirements = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => lockScope.parse(value))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await (context.supabase as any).rpc(
      "list_sales_signed_baseline_requirements",
      { p_opportunity: data.opportunityId, p_version: data.versionId },
    );
    if (isPendingContract(error?.code)) return [];
    if (error) throw new Error("Baseline lock status could not be loaded.");
    return z
      .array(
        z.object({
          requirement_id: uuid,
          revision_number: z.number().int().positive(),
          baseline_id: uuid.nullable(),
          blockers: z.array(z.string()),
        }),
      )
      .parse(rows);
  });

export const lockSignedBaseline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) =>
    z
      .object({
        requirementId: uuid,
        requirementRevision: z.number().int().positive(),
        versionId: uuid,
        requestKey: uuid,
      })
      .parse(value),
  )
  .handler(async ({ data, context }) => {
    const { data: id, error } = await (context.supabase as any).rpc("lock_sales_signed_baseline", {
      p_requirement: data.requirementId,
      p_expected_revision: data.requirementRevision,
      p_version: data.versionId,
      p_request_key: data.requestKey,
    });
    if (error) {
      const blocker =
        error.code === "P0001" && typeof error.message === "string"
          ? error.message
          : "Could not confirm the baseline lock. Refresh or retry this revision.";
      throw new Error(blocker);
    }
    return uuid.parse(id);
  });
