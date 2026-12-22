import { z } from "zod";

const schema = z.object({
  _assignment_id: z.string().uuid(),
  _quantity: z.number().int().positive().max(2147483647),
  _idempotency_key: z.string().uuid(),
  _lot_id: z.string().uuid().optional(),
}).strict();
export type ReturnRequest = z.infer<typeof schema>;
type Reply = { data: { return_number?: string; assignment_id?: string } | null; error: { code?: string; message?: string } | null };

function slot(actor: string) {
  if (!actor || actor.startsWith("user-")) throw new Error("Staff sign-in required");
  return "ssm:pending-return:" + actor;
}

export function pendingReturn(storage: Storage, actor: string) {
  return schema.nullable().parse(JSON.parse(storage.getItem(slot(actor)) ?? "null"));
}

export async function postReturn(storage: Storage, actor: string, input: ReturnRequest,
  send: (method: string, payload: ReturnRequest) => Promise<Reply>) {
  const payload = schema.parse(input);
  const previous = pendingReturn(storage, actor);
  const encoded = JSON.stringify(payload);
  if (previous && JSON.stringify(previous) !== encoded) throw new Error("Resolve the previous return first");
  storage.setItem(slot(actor), encoded);
  const { data, error } = await send(payload._lot_id ? "post_selected_lot_return" : "post_material_return", payload);
  if (error && ["P0001", "22023", "42501"].includes(error.code ?? "")) {
    storage.removeItem(slot(actor));
    throw new Error(error.message || "Return rejected");
  }
  if (error || !data?.return_number || data.assignment_id !== payload._assignment_id) {
    throw new Error("Return receipt not confirmed");
  }
  storage.removeItem(slot(actor));
  return data.return_number;
}
