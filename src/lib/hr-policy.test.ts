import { expect, it, vi } from "vitest";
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
import { acknowledgePolicy } from "./hr.functions";
import { fetchPolicyOverview } from "./hr";
const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const policy = { id: "p", version: "2", is_active: true, published_at: "2020-01-01" };
const receipt = {
  id: "r",
  employee_id: "me",
  policy_id: "p",
  policy_version: "2",
  policy,
  acknowledged_at: "2021-01-01",
};
function query(data: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi
      .fn()
      .mockResolvedValue({ data, count: Array.isArray(data) ? data.length : 0, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    insert: vi.fn().mockResolvedValue({ error: null }),
  };
}
it("filters a manager's readable receipts down to their own", async () => {
  const user = query({ id: "me" }),
    receipts = query([{ ...receipt, employee_id: "someone" }]);
  from
    .mockReturnValueOnce(user)
    .mockReturnValueOnce(query([policy]))
    .mockReturnValueOnce(receipts);
  const result = await fetchPolicyOverview("actor");
  expect(user.eq).toHaveBeenCalledWith("user_id", "actor");
  expect(receipts.eq).toHaveBeenCalledWith("employee_id", "me");
  expect(result.acknowledgedPolicyIds.size).toBe(0);
});
function run(current: unknown, rows: ReturnType<typeof query>) {
  const tables = {
    employees: query({ id: "me" }),
    hr_policies: query(current),
    hr_policy_acknowledgements: rows,
    activity_log: query(null),
  };
  const handler = acknowledgePolicy as unknown as (args: unknown) => Promise<unknown>;
  return handler({
    data: { policyId: "p", version: "2" },
    context: { userId: "actor", supabase: { from: (table: keyof typeof tables) => tables[table] } },
  });
}
it.each([
  { version: "3" },
  { is_active: false },
  { published_at: null },
  { published_at: "2099-01-01" },
])("rejects stale or unpublished revisions %#", async (change) => {
  const rows = query(receipt);
  await expect(run({ ...policy, ...change }, rows)).rejects.toThrow(/unavailable/);
  expect(rows.insert).not.toHaveBeenCalled();
});
it("rejects a mismatched readback", async () => {
  await expect(run(policy, query({ ...receipt, employee_id: "other" }))).rejects.toThrow(
    /verified/,
  );
});
it.each([false, true])("confirms the original receipt on save or retry %s", async (duplicate) => {
  const rows = query(receipt);
  if (duplicate) rows.insert.mockResolvedValue({ error: { code: "23505" } });
  await expect(run(policy, rows)).resolves.toMatchObject({
    version: "2",
    acknowledgedAt: receipt.acknowledged_at,
  });
  expect(rows.insert).toHaveBeenCalledWith({
    policy_id: "p",
    employee_id: "me",
    policy_version: "2",
  });
});

it.each([null, "1", "2"])("checks the employee receipt version %s", async (version) => {
  from
    .mockReturnValueOnce(query({ id: "me" }))
    .mockReturnValueOnce(query([policy]))
    .mockReturnValueOnce(query([{ ...receipt, policy_version: version }]));
  const result = await fetchPolicyOverview("actor");
  expect(result.acknowledgedPolicyIds.has("p")).toBe(version === "2");
  expect(result.legacyPolicyIds.has("p")).toBe(version === null);
});
it("does not treat a legacy acknowledgement as a successful retry", async () => {
  const rows = query({ ...receipt, policy_version: null });
  rows.insert.mockResolvedValue({ error: { code: "23505" } });
  await expect(run(policy, rows)).rejects.toThrow(/verified/);
});
it.each(["42703", "PGRST204", "42501"])(
  "only tolerates missing policy version columns (%s)",
  async (code) => {
    const rows = query([]);
    rows.range.mockResolvedValue({
      error: { code, message: "policy_version unavailable" },
      count: null,
      data: null,
    });
    from
      .mockReturnValueOnce(query({ id: "me" }))
      .mockReturnValueOnce(query([policy]))
      .mockReturnValueOnce(rows);
    const result = fetchPolicyOverview("actor");
    if (code === "42501") await expect(result).rejects.toThrow(/Incomplete/);
    else
      await expect(result).resolves.toMatchObject({
        revisionReady: false,
        policies: [policy],
        acknowledgedPolicyIds: new Set(),
      });
  },
);
