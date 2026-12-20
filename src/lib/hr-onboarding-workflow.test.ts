import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (handler: unknown) => handler };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { launchEmployeeOnboarding } from "./hr.functions";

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
    invitationStatus: userId ? "account_linked" : "pending", existing: true,
  });
  expect(from.mock.calls.map(([table]) => table)).toEqual(["hr_applications", "hr_employee_onboardings"]);
});
