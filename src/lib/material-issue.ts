import { z } from "zod";

export const issueSchema = z.object({
  _assignee_id: z.string().uuid(),
  _project_id: z.string().uuid().nullable(),
  _project_name: z.string().nullable(),
  _notes: z.string().nullable(),
  _items: z.array(z.object({
    component_id: z.string().uuid(), location_id: z.string().uuid(),
    quantity: z.number().int().positive().max(2147483647),
  }).strict()).min(1),
  _idempotency_key: z.string().uuid(),
}).strict();

export type IssuePayload = z.infer<typeof issueSchema>;

export function validateIssueItems(items: IssuePayload["_items"], balances: Map<string, number>) {
  const used = new Map<string, number>();
  for (const item of items) {
    const key = item.component_id + "::" + item.location_id;
    const total = (used.get(key) ?? 0) + item.quantity;
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new Error("Enter whole quantities of at least one piece.");
    const limit = balances.get(key);
    if (limit == null || !Number.isFinite(limit) || total > limit) throw new Error("Requested quantity exceeds verified stock at this location.");
    used.set(key, total);
  }
}

export function issueSlot(actor: string) {
  if (!actor) throw new Error("Sign in to issue materials.");
  return "ssm:pending-issue:" + actor;
}

export function rememberIssue(storage: Storage, actor: string, request: IssuePayload) {
  const key = issueSlot(actor);
  const saved = storage.getItem(key);
  const encoded = JSON.stringify(issueSchema.parse(request));
  if (saved && saved !== encoded) throw new Error("Review the pending issue before starting another.");
  storage.setItem(key, encoded);
}
