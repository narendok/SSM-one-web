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

const { adminFrom } = vi.hoisted(() => ({ adminFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: adminFrom } }));

import { acceptExternalInvitation, getExternalPortal, respondToExternalReview } from "./external-portal.functions";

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

it.each([
  ["another@example.test", "2026-10-17", null],
  ["client@example.test", null, null],
  ["client@example.test", "2026-10-17", "different-account"],
])("requires the invited verified identity before updating a contact", async (email, confirmedAt, owner) => {
  const update = vi.fn();
  adminFrom.mockImplementation((table: string) => {
    const data = table === "external_portal_access"
      ? { id: "access", external_contact_id: "contact", is_active: true }
      : { email: "client@example.test", user_id: owner };
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data, error: null }), update };
    return query;
  });
  const accept = acceptExternalInvitation as unknown as (input: unknown) => Promise<unknown>;
  await expect(accept({
    data: { token: "invitation" },
    context: {
      userId: "account",
      supabase: { auth: { getUser: async () => ({
        data: { user: { id: "account", email, email_confirmed_at: confirmedAt } },
        error: null,
      }) } },
    },
  })).rejects.toThrow("verified email address");
  expect(update).not.toHaveBeenCalled();
});

it("links the verified recipient and stamps invitation acceptance", async () => {
  const bindUnassigned = vi.fn();
  const stamp = vi.fn().mockResolvedValue({ error: null });
  const contactUpdate = vi.fn();
  adminFrom.mockImplementation((table: string) => {
    const access = table === "external_portal_access";
    const data = access
      ? { id: "access", external_contact_id: "contact", is_active: true }
      : { email: "Client@example.test", user_id: null };
    const read = { select: () => read, eq: () => read, maybeSingle: async () => ({ data, error: null }) };
    const update = {
      eq: vi.fn().mockReturnThis(),
      is: bindUnassigned,
      select: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({ data: { id: "contact" }, error: null }),
    };
    bindUnassigned.mockReturnValue(update);
    contactUpdate.mockReturnValue(update);
    return { ...read, update: access ? () => ({ eq: stamp }) : contactUpdate };
  });
  const accept = acceptExternalInvitation as unknown as (input: unknown) => Promise<unknown>;
  await expect(accept({
    data: { token: "invitation" },
    context: {
      userId: "account",
      supabase: { auth: { getUser: async () => ({
        data: { user: { id: "account", email: "client@example.test", email_confirmed_at: "2026-10-17" } },
        error: null,
      }) } },
    },
  })).resolves.toEqual({ ok: true });
  expect(bindUnassigned).toHaveBeenCalledWith("user_id", null);
  expect(contactUpdate).toHaveBeenCalledWith(expect.objectContaining({ user_id: "account", portal_enabled: true }));
  expect(stamp).toHaveBeenCalledWith("id", "access");
});

it("reports a failed document read instead of returning an empty workspace", async () => {
  const rpc = vi.fn();
  const load = getExternalPortal as unknown as (input: unknown) => Promise<unknown>;
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: { id: "contact" }, error: null }),
      order: async () => table === "external_share_snapshots"
        ? { data: null, error: { message: "read failed" } }
        : { data: [], error: null },
    };
    return query;
  };
  await expect(load({
    context: { userId: "client", supabase: { from, rpc } },
  })).rejects.toThrow("The external workspace could not be loaded");
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  [{ data: { revision: 2, groups: [1, 5], rationale: "private" } }, { revision: 2, groups: [1, 5] }],
  [{ data: { revision: 3, groups: [3, 3] } }, null],
  [{ error: { code: "42501" } }, null],
  [{ error: { code: "PGRST202" } }, { revision: 0, groups: [1,2,3,4,5,6,7] }],
])("limits external wizard settings to the effective policy for the active scope %j", async (reply, expected) => {
  const customer = "00000000-0000-4000-8000-000000000010";
  const opportunity = "00000000-0000-4000-8000-000000000020";
  const rpc = vi.fn(async (name) => name === "client_intake_groups" ? reply : {});
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: { id: "contact" } }),
      order: async () => ({
        data: table === "external_portal_access" ? [{
          portal_type: "CLIENT_REQUIREMENTS", is_active: true, expires_at: null,
          access_scope: { customerIds: [customer], opportunityIds: [opportunity] },
        }] : [],
      }),
    };
    return query;
  };
  const run = getExternalPortal as unknown as (request: unknown) => Promise<{ intakePolicy: unknown }>;
  const result = await run({ context: { userId: "client", supabase: { from, rpc } } });
  expect(result.intakePolicy).toEqual(expected);
  expect(rpc).toHaveBeenCalledWith("client_intake_groups", {
    p_opportunity_id: opportunity, p_customer_id: customer,
  });
});
