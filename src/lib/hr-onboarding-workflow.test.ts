import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { launchEmployeeOnboarding, updateEmployeeOnboardingItem } from "./hr.functions";

it.each([null, "user-linked"])("reopens the saved checklist with account link %s", async (userId) => {
  const from = vi.fn((table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: null, data: table === "hr_applications"
      ? { id: "application", stage: "hired", status: "hired" }
      : { id: "checklist", employee_id: "employee", employee: { employee_code: "EMP-4", user_id: userId } },
    }) }) }),
  }));
  const handler = launchEmployeeOnboarding as unknown as (args: unknown) => Promise<unknown>;
  await expect(handler({
    data: { applicationId: "application" },
    context: { userId: "hr", supabase: { from, rpc: async () => ({ data: true, error: null }) } },
  })).resolves.toEqual({
    employeeId: "employee", onboardingId: "checklist", employeeCode: "EMP-4",
    invitationStatus: userId ? "account_linked" : "pending", checklistIncomplete: false, existing: true,
  });
  expect(from.mock.calls.map(([table]) => table)).toEqual(["hr_applications", "hr_employee_onboardings"]);
});

it.each(["completed", "pending"])("handles checklist completion from %s without duplicate writes", async (status) => {
  const query = { eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: null, error: null }) };
  const update = vi.fn(() => query);
  const from = vi.fn((table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: table === "employees" ? { id: "employee" }
        : { id: "step", status, owner_user_id: "hr", onboarding: { employee_id: "employee", status: "in_progress" } },
      error: null,
    }) }) }),
    update,
  }));
  const handler = updateEmployeeOnboardingItem as unknown as (args: unknown) => Promise<unknown>;
  const result = handler({ data: { itemId: "step", status: "completed" },
    context: { userId: "hr", supabase: { from, rpc: async () => ({ data: true, error: null }) } } });
  if (status === "completed") {
    await expect(result).resolves.toEqual({ id: "step", status: "completed" });
    expect(update).not.toHaveBeenCalled();
  } else {
    await expect(result).rejects.toThrow("could not be confirmed");
    expect(query.eq).toHaveBeenCalledWith("status", "pending");
    expect(query.eq).toHaveBeenCalledWith("owner_user_id", "hr");
  }
});

it("rejects unassigned steps without onboarding authority", async () => {
  const update = vi.fn();
  const from = vi.fn((table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: table === "employees" ? null
        : { id: "step", status: "pending", owner_user_id: null, onboarding: null },
      error: null,
    }) }) }),
    update,
  }));
  const handler = updateEmployeeOnboardingItem as unknown as (args: unknown) => Promise<unknown>;
  await expect(handler({
    data: { itemId: "step", status: "completed" },
    context: { userId: "employee-user", supabase: { from, rpc: async () => ({ data: false, error: null }) } },
  })).rejects.toThrow("You do not have permission");
  expect(update).not.toHaveBeenCalled();
});

it.each([
  { ids: ["a"], review: true },
  { ids: ["a", "old"], review: true },
  { ids: ["a", "a", "b"], review: true },
  { ids: ["b", null, "a"], review: false },
  { ids: null, review: true },
])("checks every saved template step on retry without rewriting $ids", async ({ ids, review }) => {
  const from = (table: string) => ({
    select: () => ({ eq: () => {
      if (table === "hr_onboarding_items") return { data: [{ id: "a" }, { id: "b" }] };
      if (table === "hr_employee_onboarding_items") return {
        data: ids?.map(source_item_id => ({ source_item_id })) ?? null,
        error: ids ? null : { message: "read failed" },
      };
      return { maybeSingle: async () => ({ data: table === "hr_applications"
        ? { stage: "hired", status: "hired" }
        : { id: "saved", employee_id: "employee", plan_id: "plan" } }) };
    } }),
  });
  const handler = launchEmployeeOnboarding as unknown as (args: unknown) => Promise<unknown>;
  await expect(handler({
    data: { applicationId: "application" },
    context: { userId: "hr", supabase: { from, rpc: async () => ({ data: true }) } },
  })).resolves.toMatchObject({ onboardingId: "saved", existing: true, checklistIncomplete: review });
});

const adminFrom = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: adminFrom, auth: { admin: {
    listUsers: async () => ({ data: { users: [{ id: "linked", email: "new@example.org" }] } }),
  } } },
}));

it.each([1, 2])("requires both provisioning receipts without a template (%i returned)", async (count) => {
  const insert = vi.fn(() => ({ select: async () => ({
    data: ["Review asset and PPE allocation", "Record supervised skill baseline"].slice(0, count).map(title => ({ source_item_id: null, title, owner_kind: "hr", is_required: true })),
  }) }));
  adminFrom.mockImplementation((table: string) => table === "hr_employee_onboarding_items" ? { insert } : {
    insert: () => ({ select: () => ({ single: async () => ({ data: { id: table } }) }) }),
  });
  const from = (table: string) => ({
    insert: async () => ({ error: null }),
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "hr_applications"
      ? { stage: "hired", status: "hired", candidate: { full_name: "New Hire" },
          posting: { department_id: "dept", department: { code: "EOL" } } }
      : table === "hr_offers" ? { application_id: "app", status: "accepted" } : null }) }) }),
  });
  const handler = launchEmployeeOnboarding as unknown as (args: unknown) => Promise<{ checklistIncomplete?: boolean }>;
  const result = await handler({
    data: { applicationId: "app", officialEmail: "new@example.org", startDate: "2026-12-03" },
    context: { userId: "hr", supabase: { from, rpc: async () => ({ data: true }) } },
  });
  expect(insert).toHaveBeenCalledWith([
    expect.objectContaining({ owner_user_id: "hr", due_date: "2026-12-03", is_required: true,
      description: expect.stringContaining("EOL-07") }),
    expect.objectContaining({ owner_kind: "hr", is_required: true,
      description: expect.stringContaining("TRAINEE_SUPERVISED") }),
  ]);
  expect(Boolean(result.checklistIncomplete)).toBe(count !== 2);
});

it.each([
  ["employee", "in_progress", false, "permission"],
  ["owner", "completed", false, "active onboarding"],
  ["hr", "cancelled", true, "active onboarding"],
  ["hr", "not_started", true, "active onboarding"],
  ["owner", "in_progress", false, ""],
  ["hr", "in_progress", true, ""],
] as const)("checks %s authority for %s onboarding", async (userId, status, manages, failure) => {
  const update = vi.fn();
  const from = (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: table === "employees" ? { id: "employee" } : {
        id: "step", owner_user_id: "owner", status: "completed",
        onboarding: { employee_id: "employee", status },
      },
    }) }) }),
    update,
  });
  const handler = updateEmployeeOnboardingItem as unknown as (args: unknown) => Promise<unknown>;
  const result = handler({
    data: { itemId: "step", status: failure ? "pending" : "completed" },
    context: { userId, supabase: { from, rpc: async () => ({ data: manages }) } },
  });
  if (failure) await expect(result).rejects.toThrow(failure);
  else await expect(result).resolves.toEqual({ id: "step", status: "completed" });
  expect(update).not.toHaveBeenCalled();
});

it.each([0, 1, 2])("reopens a custom onboarding with %i saved HR reviews", async (count) => {
  const reviews = [{ title: "Assets" }, { title: "Skills" }];
  const from = (table: string) => ({
    select: () => ({ eq: () => table === "hr_employee_onboarding_items"
      ? { data: reviews.slice(0, count).map(step => ({
        ...step, owner_kind: "hr", is_required: true, source_item_id: null,
      })) }
      : { maybeSingle: async () => ({ data: table === "hr_applications"
        ? { stage: "hired", status: "hired" }
        : { id: "existing", employee_id: "employee", plan_id: null, provisioning_reviews: reviews } }) },
    }),
  });
  const handler = launchEmployeeOnboarding as unknown as (args: unknown) => Promise<unknown>;
  await expect(handler({
    data: { applicationId: "app" },
    context: { userId: "hr", supabase: { from, rpc: async () => ({ data: true }) } },
  })).resolves.toMatchObject({ existing: true, checklistIncomplete: count !== 2 });
});

it.each([null, {application_id:"application",status:"sent"}, {application_id:"other",status:"accepted"}])(
  "requires this application’s accepted offer before provisioning %#", async offer => {
    const from = vi.fn((table:string)=>({
      select:()=>({eq:()=>({maybeSingle:async()=>({error:null,data:table==="hr_applications"
        ? {id:"application",stage:"hired",status:"hired"} : table==="hr_offers" ? offer : null})})}),
    }));
    const handler = launchEmployeeOnboarding as unknown as (args: unknown) => Promise<unknown>;
    await expect(handler({data:{applicationId:"application"},
      context:{userId:"hr",supabase:{from,rpc:async()=>({data:true,error:null})}}})).rejects.toThrow(/accepted offer/);
    expect(from.mock.calls.map(([name])=>name)).toEqual(["hr_applications","hr_employee_onboardings","hr_offers"]);
  });
