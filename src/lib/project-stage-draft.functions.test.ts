import { expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown) => input;
    const builder = {
      middleware: () => builder,
      inputValidator: (validator: typeof validate) => {
        validate = validator;
        return builder;
      },
      handler:
        (handler: (args: unknown) => Promise<unknown>) =>
        ({ data, context }: { data: unknown; context: unknown }) =>
          handler({ data: validate(data), context }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

import { createProjectStageDraft } from "./project-stage-draft.functions";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

it.each([true, false])(
  "confirms lifecycle generation only against the exact actor receipt (%s)",
  async (matches) => {
    const input = { projectId: id(1), templateId: id(2), requestKey: id(3) };
    const result = {
      project_id: id(1),
      template_id: id(2),
      template_version: 2,
      state: "DRAFT",
      stage_record_ids: [id(4)],
      task_ids: [id(5)],
    };
    const receipt = {
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi
        .fn()
        .mockResolvedValue({
          data: { result: { ...result, template_version: matches ? 2 : 3 } },
          error: null,
        }),
    };
    const db = {
      rpc: vi.fn().mockResolvedValue({ data: result, error: null }),
      from: vi.fn().mockReturnValue({ select: () => receipt }),
    };
    const run = createProjectStageDraft as unknown as (args: unknown) => Promise<unknown>;
    const promise = run({ data: input, context: { supabase: db, userId: id(6) } });
    if (matches) await expect(promise).resolves.toEqual({ stages: 1, version: 2 });
    else await expect(promise).rejects.toThrow("receipt could not be verified");
    expect(receipt.eq).toHaveBeenCalledWith("requested_by", id(6));
    expect(receipt.eq).toHaveBeenCalledWith("request_key", input.requestKey);
  },
);
