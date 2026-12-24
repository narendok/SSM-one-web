import { policySchema } from "./intake-policy";
import { z } from "zod";

const boundedText = (max: number) => z.string().trim().min(1).max(max);

export const clientRequirementIntakeSchema = z.object({
  intakePolicy: policySchema.optional(),
  opportunityId: z.string().uuid(),
  customerId: z.string().uuid(),
  requestKey: z.string().uuid(),
  title: boundedText(240),
  description: boundedText(12_000),
  guidedParameters: z.array(z.object({ id: z.string().regex(/^INT-\d{4}$/), value: boundedText(2000) })).max(1000).optional(),
  customerReference: z.string().trim().max(240).nullable(),
});

export const feasibilityAssignmentSchema = z.object({
  requirementId: z.string().uuid(),
  reviewerUserId: z.string().uuid(),
  departmentId: z.string().uuid(),
});

export const feasibilityResponseSchema = z.object({
  reviewId: z.string().uuid(),
  requestKey: z.string().uuid(),
  verdict: z.enum(["feasible", "feasible_with_conditions", "not_feasible"]),
  findings: boundedText(12_000),
  assumptions: z.string().trim().max(12_000).nullable(),
  risks: z.string().trim().max(12_000).nullable(),
});

/** Immutable identifiers required to inspect one protected Sales-create receipt graph. */
export const salesBoundRequirementReadScopeSchema = z.object({
  opportunityId: z.string().uuid(),
  customerId: z.string().uuid(),
  masterSpecificationVersionId: z.string().uuid(),
  requestKey: z.string().uuid(),
  rollbackRequestKey: z.string().uuid().nullable(),
});

export type SalesBoundRequirementReadScope = z.infer<typeof salesBoundRequirementReadScopeSchema>;

/** Immutable identifiers required to inspect one protected commercial-save receipt graph. */
export const salesCommercialReadScopeSchema = z.object({
  requirementId: z.string().uuid(),
  expectedRevisionNumber: z.number().int().nonnegative(),
  requestKey: z.string().uuid(),
});

export type SalesCommercialReadScope = z.infer<typeof salesCommercialReadScopeSchema>;

/** Immutable identifiers required to inspect one protected baseline-approval receipt graph. */
export const salesBaselineReadScopeSchema = z.object({
  requirementId: z.string().uuid(),
  expectedRevisionNumber: z.number().int().positive(),
  sourceRevisionId: z.string().uuid(),
  masterSpecificationVersionId: z.string().uuid(),
  requestKey: z.string().uuid(),
});

export type SalesBaselineReadScope = z.infer<typeof salesBaselineReadScopeSchema>;

/** Immutable identifiers required to inspect one assigned-reviewer response receipt graph. */
export const salesReviewerResponseReadScopeSchema = z.object({
  reviewId: z.string().uuid(),
  requirementId: z.string().uuid(),
  sourceRevisionId: z.string().uuid(),
  masterSpecificationVersionId: z.string().uuid(),
  requestKey: z.string().uuid(),
});

export type SalesReviewerResponseReadScope = z.infer<typeof salesReviewerResponseReadScopeSchema>;

export type ClientRequirementIntake = z.infer<typeof clientRequirementIntakeSchema>;
export type FeasibilityResponse = z.infer<typeof feasibilityResponseSchema>;

export function clientRequirementRequestKey(current: string | null): string {
  return current ?? crypto.randomUUID();
}

export const protectedIntakeAvailability = {
  available: false,
  reason: "Client requirement submission and feasibility responses stay unavailable until the protected database contract passes isolated acceptance.",
} as const;

export const controlledRequirementAvailability = {
  available: false,
  reason: "Creating a requirement bound to an immutable Master Specification version stays unavailable until the protected database contract passes isolated acceptance.",
  dependency: "A protected atomic requirement-creation routine must verify the opportunity/customer pair, pin the selected Master Specification version, create revision 1 and its audit receipt together, and reject replay or mismatched sources.",
} as const;

/**
 * The handover controls deliberately remain present but unavailable until the
 * installed atomic contract passes caller and workflow acceptance. A due date is
 * not collected here because the existing feasibility-review record has no
 * due-date field; pretending it is saved would create a misleading workflow.
 */
export const salesFeasibilityHandoverAvailability = {
  available: false,
  reason: "Sending for feasibility is not available yet.",
  detail: "The saved handover is installed. Reviewer access and end-to-end delivery still need verification before sending is enabled.",
  dueDateDetail: "Due dates are not available because the current review record does not store a due date.",
} as const;

export function clientRequirementState(input: { expiresAt: string | null; isActive: boolean; revokedAt: string | null }, now = new Date()): "ACTIVE" | "EXPIRED" | "REVOKED" {
  if (!input.isActive || input.revokedAt) return "REVOKED";
  if (input.expiresAt && new Date(input.expiresAt) <= now) return "EXPIRED";
  return "ACTIVE";
}

export function mayRecordFeasibility(input: { assignedTo: string | null; actorId: string; isEngineeringManager: boolean; isActiveDepartmentMember: boolean; status: string | null }): boolean {
  return input.assignedTo !== null
    && input.status !== null
    && ["pending", "in_review"].includes(input.status)
    && input.assignedTo === input.actorId
    && input.isEngineeringManager
    && input.isActiveDepartmentMember;
}

export function mayExposeClientRequirement(input: { isActive: boolean; revokedAt: string | null; expiresAt: string | null; accessScope: unknown; opportunityId: string; customerId: string }, now = new Date()): boolean {
  if (clientRequirementState(input, now) !== "ACTIVE" || !input.accessScope || typeof input.accessScope !== "object") return false;
  const scope = input.accessScope as { opportunityIds?: unknown; customerIds?: unknown };
  return Array.isArray(scope.opportunityIds) && Array.isArray(scope.customerIds)
    && scope.opportunityIds.includes(input.opportunityId)
    && scope.customerIds.includes(input.customerId);
}

