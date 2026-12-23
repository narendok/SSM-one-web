import { beforeEach, describe, expect, it, vi } from "vitest";

const { adminFrom, insert } = vi.hoisted(() => ({ adminFrom: vi.fn(), insert: vi.fn() }));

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
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: adminFrom },
}));

import { advanceCustomerReturn, savePhase9Record, takeServiceComplaint, advanceServiceComplaint } from "./phase9.functions";

const complaintId = "00000000-0000-4000-8000-000000000001";
const claimId = "00000000-0000-4000-8000-000000000002";
const otherComplaintId = "00000000-0000-4000-8000-000000000003";
const complaint = { status: "OPEN", customer_id: "customer", production_unit_id: "unit" };
const claim = { complaint_id: complaintId, customer_id: "customer", production_unit_id: null };

function saveReturn({
  payload = {},
  readableClaim = claim as {
    complaint_id: string;
    customer_id: string;
    production_unit_id: string | null;
  } | null,
  readableComplaint = complaint as typeof complaint | null,
  allowed = true,
} = {}) {
  const from = vi.fn((table: string) => ({
    select: () => ({
      eq: (field: string, id: string) => ({
        maybeSingle: async () => ({
          data:
            field !== "id"
              ? null
              : table === "customer_warranty_claims" && id === claimId
                ? readableClaim
                : table === "customer_complaints" && id === complaintId
                  ? readableComplaint
                  : null,
          error: null,
        }),
      }),
    }),
  }));
  const run = savePhase9Record as unknown as (request: unknown) => Promise<{ id: string }>;
  return run({
    data: {
      table: "customer_returns",
      payload: { warranty_claim_id: claimId, return_reason: "Check serial", ...payload },
    },
    context: {
      userId: "service-employee",
      supabase: { from, rpc: async () => ({ data: allowed, error: null }) },
    },
  });
}

describe("return creation from warranty evidence", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    adminFrom.mockReturnValue({ insert });
    insert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: "new-return" }, error: null }) }),
    });
  });

  it("carries the linked complaint and unit forward using accessible evidence", async () => {
    await expect(
      saveReturn({ payload: { customer_id: "spoofed", status: "CLOSED" } }),
    ).resolves.toEqual({ id: "new-return" });

    expect(adminFrom).toHaveBeenCalledWith("customer_returns");
    expect(insert).toHaveBeenCalledExactlyOnceWith({
      complaint_id: complaintId,
      warranty_claim_id: claimId,
      return_reason: "Check serial",
      received_date: undefined,
      status: "EXPECTED",
      customer_id: "customer",
      production_unit_id: "unit",
      created_by: "service-employee",
    });
  });

  it.each(["customer_complaints", "customer_warranty_claims", "customer_returns"])(
    "keeps existing %s records out of generic updates",
    async (table) => {
      const run = savePhase9Record as unknown as (request: unknown) => Promise<unknown>;
      await expect(
        run({
          data: { table, id: complaintId, payload: { status: "CLOSED" } },
          context: { supabase: { rpc: async () => ({ data: true }) } },
        }),
      ).rejects.toThrow("dedicated service workflow");
      expect(adminFrom).not.toHaveBeenCalled();
    },
  );

  it.each([{ customer_id: "other" }, { production_unit_id: "other" }])(
    "rejects conflicting warranty evidence %o",
    async (change) => {
      await expect(saveReturn({ readableClaim: { ...claim, ...change } })).rejects.toThrow(
        "different customers or units",
      );
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it("rejects a return linked through a warranty to a closed complaint", async () => {
    await expect(
      saveReturn({ readableComplaint: { ...complaint, status: "CLOSED" } }),
    ).rejects.toThrow("active complaint");
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects an unrelated selected complaint", async () => {
    await expect(saveReturn({ payload: { complaint_id: otherComplaintId } })).rejects.toThrow(
      "must belong to the selected complaint",
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    { ...complaint, customer_id: "another-customer" },
    { ...complaint, production_unit_id: "another-unit" },
  ])("rejects conflicting customer or unit evidence", async (readableComplaint) => {
    await expect(
      saveReturn({
        readableClaim: { ...claim, production_unit_id: "unit" },
        readableComplaint,
      }),
    ).rejects.toThrow("different customers or units");
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects an inaccessible claim or linked complaint before writing", async () => {
    await expect(saveReturn({ readableClaim: null })).rejects.toThrow("accessible warranty claim");
    await expect(saveReturn({ readableComplaint: null })).rejects.toThrow(
      "complaint is not accessible",
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it("requires return write permission", async () => {
    await expect(saveReturn({ allowed: false })).rejects.toThrow("do not have permission");
    expect(adminFrom).not.toHaveBeenCalled();
  });
});

describe("Service complaint shipped-unit handoff", () => {
  const dispatchId = "00000000-0000-4000-8000-000000000010";
  const unitId = "00000000-0000-4000-8000-000000000011";

  it("rejects a malformed dispatch ID before reading shipment evidence", async () => {
    vi.resetAllMocks();
    const from = vi.fn();
    const run = savePhase9Record as unknown as (request: unknown) => Promise<unknown>;
    await expect(run({
      data: {
        table: "customer_complaints",
        payload: {
          title: "Shipped device",
          description: "Needs support",
          severity: "LOW",
          dispatch_id: "DSP-001",
        },
      },
      context: {
        userId: "service-employee",
        supabase: { from, rpc: async () => ({ data: true, error: null }) },
      },
    })).rejects.toThrow("Enter a valid dispatch ID.");
    expect(from).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([true, false])("validates dispatch membership before insert (%s)", async (readable) => {
    vi.resetAllMocks();
    adminFrom.mockReturnValue({ insert });
    insert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: "new-complaint" }, error: null }) }),
    });
    const findUnit = vi.fn(async () => ({
      data: readable ? { production_unit_id: unitId } : null,
      error: null,
    }));
    const matchUnit = vi.fn(() => ({ maybeSingle: findUnit }));
    const matchDispatch = vi.fn(() => ({ eq: matchUnit }));
    const run = savePhase9Record as unknown as (request: unknown) => Promise<{ id: string }>;
    const request = run({
      data: {
        table: "customer_complaints",
        payload: { title: "Shipped device", description: "Needs support", severity: "LOW",
          dispatch_id: dispatchId, production_unit_id: unitId },
      },
      context: {
        userId: "service-employee",
        supabase: {
          rpc: async () => ({ data: true, error: null }),
          from: (table: string) => ({ select: () => ({
            eq: table === "production_dispatch_units" ? matchDispatch : () => ({
              maybeSingle: async () => ({ data: { customer_id: "customer", status: "DISPATCHED" }, error: null }),
            }),
          }) }),
        },
      },
    });
    if (readable) {
      await expect(request).resolves.toEqual({ id: "new-complaint" });
      expect(insert).toHaveBeenCalledWith(expect.objectContaining({
        dispatch_id: dispatchId, production_unit_id: unitId, customer_id: "customer",
      }));
    } else {
      await expect(request).rejects.toThrow("Select an accessible shipped unit");
      expect(insert).not.toHaveBeenCalled();
    }
    expect(matchDispatch).toHaveBeenCalledWith("dispatch_id", dispatchId);
    expect(matchUnit).toHaveBeenCalledWith("production_unit_id", unitId);
  });
});

it.each(["SER-41", "WRONG", undefined])("checks the physical RMA serial %s before receiving", async (serial) => {
  const query = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => ({ data: { id: "return", status: "RECEIVED" }, error: null })),
  };
  const update = vi.fn(() => query);
  const run = advanceCustomerReturn as unknown as (request: unknown) => Promise<unknown>;
  const result = run({
    data: { returnId: "return", step: { status: "RECEIVED", receivedDate: "2026-09-23", serial } },
    context: {
      userId: "service",
      supabase: {
        rpc: async () => ({ data: true, error: null }),
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { production_unit_id: "unit", unit: { serial_number: "SER-41" } }, error: null,
                }),
              }),
            }),
          }),
          update,
        }),
      },
    },
  });
  if (serial === "SER-41") {
    await expect(result).resolves.toMatchObject({ status: "RECEIVED" });
    expect(query.eq).toHaveBeenCalledWith("production_unit_id", "unit");
  } else {
    await expect(result).rejects.toThrow("Confirm the exact shipped serial");
    expect(update).not.toHaveBeenCalled();
  }
});

describe("service ticket ownership", () => {
  function attempt(denied = "", lost = false) {
    const rpc = vi.fn(async (_fn, args) => ({ data: args._permission_key !== denied }));
    const query = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: async () => ({
        data: lost ? null : { id: complaintId, owner_user_id: "me" },
      }),
    };
    const from = vi.fn(() => query);
    const run = takeServiceComplaint as unknown as (request: unknown) => Promise<unknown>;
    const result = run({
      data: { complaintId },
      context: { userId: "me", supabase: { rpc, from } },
    });
    return { result, query, from };
  }

  it("only takes an open unassigned ticket for the authenticated employee", async () => {
    const { result, query, from } = attempt();
    await expect(result).resolves.toEqual({ id: complaintId, owner_user_id: "me" });
    expect(from).toHaveBeenCalledWith("customer_complaints");
    expect(query.update).toHaveBeenCalledWith({ owner_user_id: "me" });
    expect(query.eq).toHaveBeenCalledWith("id", complaintId);
    expect(query.in).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"]);
    expect(query.is).toHaveBeenCalledWith("owner_user_id", null);
  });

  it.each(["customer_service.edit", "customer_service.approve"])("requires %s", async (key) => {
    const { result, from } = attempt(key);
    await expect(result).rejects.toThrow("permission");
    expect(from).not.toHaveBeenCalled();
  });

  it("does not report success when another employee won the assignment", async () => {
    await expect(attempt("", true).result).rejects.toThrow("could not be confirmed");
  });
});

describe("ticket closure", () => {
  function review(block = "", changes = {}, saved = { id: complaintId, status: "CLOSED", customer_visible_update: undefined as string | undefined }) {
    const query = {
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      update: vi.fn((): unknown => query),
      maybeSingle: async () => ({ data: block === "stale" ? null : saved }),
    };
    const from = (table: string) => ({
      ...query,
      select: () => ({
        eq: () => {
          const limit = async () => ({
            data: block === table ? [{ id: "pending" }] : [],
            error: block === "unavailable" ? {} : null,
          });
          return { eq: () => ({ limit }), neq: () => ({ limit }) };
        },
      }),
    });
    const rpc = vi.fn(async (_name, args) => ({ data: args._permission_key !== block }));
    const run = advanceServiceComplaint as unknown as (input: unknown) => Promise<unknown>;
    const result = run({
      data: { complaintId, previous: "INVESTIGATING", next: "CLOSED", customerUpdate: " Resolved ", updatedAt: "stamp", ...changes },
      context: { userId: "owner", supabase: { from, rpc } },
    });
    return { query, result };
  }

  it.each(["customer_service.edit", "customer_service.approve", "customer_returns", "customer_warranty_claims", "unavailable"])("blocks %s before writing", async (block) => {
    const { query, result } = review(block);
    await expect(result).rejects.toThrow();
    expect(query.update).not.toHaveBeenCalled();
  });

  it("verifies an owned progress update without closure authority", async () => {
    const changes = { next: "INVESTIGATING", customerUpdate: " Testing " };
    const saved = { id: complaintId, status: "INVESTIGATING", customer_visible_update: "Testing" };
    const { query, result } = review("customer_service.approve", changes, saved);
    await expect(result).resolves.toEqual(saved);
    expect(query.update).toHaveBeenCalledWith({ status:"INVESTIGATING", customer_visible_update:"Testing" });
    expect(query.eq).toHaveBeenCalledWith("owner_user_id", "owner");
    await expect(review("", changes, {...saved, customer_visible_update:"Prior"}).result).rejects.toThrow("confirmed");
    await expect(review("customer_service.edit", changes, saved).result).rejects.toThrow("permission");
    await expect(review("", {...changes, customerUpdate:" "}, saved).result).rejects.toThrow("customer-visible");
  });

  it("requires investigation and a visible resolution", async () => {
    await expect(review("", { previous: "OPEN" }).result).rejects.toThrow("stage");
    await expect(review("", { customerUpdate: " " }).result).rejects.toThrow("customer-visible");
    await expect(review("stale").result).rejects.toThrow("changed");
  });

  it("updates only the current owner's unchanged ticket and keeps analysis separate", async () => {
    const { query, result } = review();
    await expect(result).resolves.toEqual({ id: complaintId, status: "CLOSED" });
    expect(query.eq).toHaveBeenCalledWith("owner_user_id", "owner");
    expect(query.eq).toHaveBeenCalledWith("updated_at", "stamp");
    expect(query.eq).toHaveBeenCalledWith("status", "INVESTIGATING");
    expect(query.eq).toHaveBeenCalledWith("id", complaintId);
    expect(query.update).toHaveBeenCalledWith({ status: "CLOSED", customer_visible_update: "Resolved" });
  });
});
