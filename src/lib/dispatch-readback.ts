export type DispatchReceipt = {
  id: string;
  customerId: string | null;
  tracking: string | null;
  unitIds: string[];
};

type Shipment = {
  id: string;
  status: string;
  customer_id: string | null;
  tracking_reference: string | null;
  units: { production_unit_id: string }[];
};

export function dispatchReadback(receipt: DispatchReceipt, row?: Shipment) {
  if (!row || row.id !== receipt.id) return "unavailable";
  const expected = new Set(receipt.unitIds);
  const actual = new Set(row.units?.map((line) => line.production_unit_id));
  if (
    row.customer_id !== receipt.customerId ||
    (row.tracking_reference?.trim() || null) !== receipt.tracking ||
    !expected.size ||
    expected.size !== receipt.unitIds.length ||
    actual.size !== expected.size ||
    actual.size !== row.units?.length ||
    receipt.unitIds.some((id) => !actual.has(id))
  )
    return "mismatch";
  return row.status === "DISPATCHED" ? "confirmed" : "pending";
}

export function productionWriteError(
  error: { code?: string; message: string } | null,
  fallback: string,
) {
  if (error?.code === "42501")
    return "Production action denied. Ask an administrator to check your role and database permissions.";
  if (error?.code === "PGRST202")
    return "Production action unavailable. Ask an administrator to verify the database function.";
  return error?.message || fallback;
}
