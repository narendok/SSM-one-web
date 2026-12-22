import { hashKey } from "@tanstack/react-query";

export type Readback = "confirmed" | "unavailable" | "mismatch";

export async function checkSpecification(
  expected: object,
  read: () => Promise<{ data: { specification_data: unknown } | null; error: unknown }>,
): Promise<Readback> {
  // JSONB may reorder keys. Array order, labels, units and values must remain exact.
  try {
    const { data, error } = await read();
    if (error || !data) return "unavailable";
    return hashKey([data.specification_data]) === hashKey([expected]) ? "confirmed" : "mismatch";
  } catch {
    // The write already returned a receipt. Never turn a failed read into a write retry.
    return "unavailable";
  }
}

export function readbackWarning(receipt: { specificationNumber: string; versionNumber: number; readback?: Readback }) {
  if (receipt.readback === "confirmed") return null;
  const issue = receipt.readback === "mismatch" ? "Saved content differs from the submitted draft." : "Saved content could not be verified.";
  return receipt.specificationNumber + " rev " + receipt.versionNumber + " saved. " + issue +
    " Review this revision in the opportunity before proceeding. Do not submit again.";
}
