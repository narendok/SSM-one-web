import { z } from "zod";

export const policySchema = z.object({
  revision: z.number().int().nonnegative(),
  groups: z.array(z.number().int().min(1).max(7)).min(1).max(7)
    .refine((ids) => ids.every((id, index) => !index || ids[index - 1] < id)),
});

export type IntakePolicy = z.infer<typeof policySchema>;

export const originalIntake: IntakePolicy = { revision: 0, groups: [1,2,3,4,5,6,7] };
