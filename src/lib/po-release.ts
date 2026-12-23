import type { PurchaseOrder } from "./procurement";
export function released(po: PurchaseOrder) {
  return !!po.approved_by && !!po.approved_at && Number.isFinite(Date.parse(po.approved_at));
}
export function dispatchAllowed(po: PurchaseOrder) {
  return po.status !== "CANCELLED" && (!po.quote_release_required || released(po));
}
