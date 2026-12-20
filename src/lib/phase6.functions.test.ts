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

import { updateIncomingInspection } from "./phase6.functions";

it.each(["ACCEPTED", "HOLD", null])("confirms the requested inspection disposition (%s)", async (actual) => {
  const id = "00000000-0000-4000-8000-000000000050";
  const saved = actual ? { id, status: actual, findings: "Verified lot", disposition_at: "2026-09-26" } : null;
  const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: saved, error: null }) }));
  const rpc = vi.fn(async (name: string) => ({ data: name === "has_permission" ? true : null, error: null }));
  const handler = updateIncomingInspection as unknown as (input: unknown) => Promise<unknown>;
  const result = handler({
    data: { id, status: "ACCEPTED", findings: "Verified lot" },
    context: { userId: "reviewer", supabase: { rpc, from: () => ({ select: () => ({ eq }) }) } },
  });
  if (actual === "ACCEPTED") await expect(result).resolves.toEqual(saved);
  else await expect(result).rejects.toThrow("could not be confirmed");
  expect(eq).toHaveBeenCalledWith("id", id);
});
