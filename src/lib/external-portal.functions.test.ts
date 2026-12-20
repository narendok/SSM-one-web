import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

import { respondToExternalReview } from "./external-portal.functions";

function respond(saved: { id: string } | null) {
  const eq = vi.fn().mockReturnThis();
  const inStatus = vi.fn().mockReturnThis();
  const select = vi.fn().mockReturnThis();
  const update = vi.fn().mockReturnValue({
    eq,
    in: inStatus,
    select,
    maybeSingle: async () => ({ data: saved, error: null }),
  });
  const rpc = vi.fn();
  const run = respondToExternalReview as unknown as (input: unknown) => Promise<unknown>;
  const result = run({
    data: {
      reviewId: "review",
      reviewUpdatedAt: "2026-10-17T00:00:00+00:00",
      response: "One parameter needs review.",
      status: "RESPONDED",
    },
    context: { supabase: { from: () => ({ update }), rpc } },
  });
  return { result, eq, inStatus, select, rpc };
}

describe("external review responses", () => {
  it("matches the displayed request version and confirms the updated row", async () => {
    const { result, eq, inStatus, select, rpc } = respond({ id: "review" });
    await expect(result).resolves.toEqual({ ok: true });
    expect(eq).toHaveBeenCalledWith("id", "review");
    expect(eq).toHaveBeenCalledWith("updated_at", "2026-10-17T00:00:00+00:00");
    expect(inStatus).toHaveBeenCalledWith("status", [
      "OPEN",
      "VIEWED",
      "IN_PROGRESS",
      "CLARIFICATION_REQUIRED",
      "RESPONDED",
      "OVERDUE",
    ]);
    expect(select).toHaveBeenCalledWith("id");
    expect(rpc).toHaveBeenCalledWith(
      "external_log_access",
      expect.objectContaining({
        _entity_id: "review",
        _event_type: "RESPONSE_SUBMITTED",
      }),
    );
  });

  it("does not log a submission when the guarded update affects no row", async () => {
    const { result, rpc } = respond(null);
    await expect(result).rejects.toThrow("Refresh the request before replying");
    expect(rpc).not.toHaveBeenCalled();
  });
});
