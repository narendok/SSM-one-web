export const iqcReviewHours = 48;
export function iqcCutoff(now: number) {
  return new Date(now - iqcReviewHours * 3600000).toISOString();
}

export function iqcQueue<T extends {
  in(column: "status", values: string[]): unknown;
  lt(column: "created_at", cutoff: string): unknown;
  eq(column: "grn_id" | "id", value: string): unknown;
}>(query: T, grn?: string, inspection?: string, cutoff?: string) {
  if (grn) query = query.eq("grn_id", grn) as T;
  if (inspection) query = query.eq("id", inspection) as T;
  if (cutoff) {
    query = query.in("status", ["PENDING", "HOLD"]) as T;
    query = query.lt("created_at", cutoff) as T;
  }
  return query;
}
