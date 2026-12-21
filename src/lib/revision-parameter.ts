import { z } from "zod";

// Legacy revisions retain exactly the evidence that was captured.
export const revisionParameter = z.object({
  id: z.string(),
  value: z.string(),
  question: z.string().min(1).max(500).optional(),
  unit: z.string().min(1).max(100).optional(),
});
export type RevisionParameter = z.infer<typeof revisionParameter>;
