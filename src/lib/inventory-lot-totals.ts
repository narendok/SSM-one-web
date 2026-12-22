import { lotStockBucket } from "./inventory";

type Lot = { location_id?: string | null; id: string; component_id: string | null; quality_status: string | null; quantity_available: number | string | null };
type Page = { data: Lot[] | null; count: number | null; error: unknown };
export type LotTotals = { released: number; held: number; rejected: number };

export async function loadLotTotals(page: (from: number, to: number) => PromiseLike<Page>, byLocation = false) {
  const totals = new Map<string, LotTotals>();
  const seen = new Set<string>();
  let expected: number | undefined;
  do {
    const { count, data, error } = await page(seen.size, seen.size + 249);
    if (error || count === null || !Number.isSafeInteger(count) || !data ||
        (expected !== undefined && count !== expected) || seen.size + data.length > count ||
        (!data.length && seen.size < count)) throw new Error("Incomplete lot register");
    expected = count;
    for (const lot of data) {
      if (!lot.id || seen.has(lot.id)) throw new Error("Lot register changed");
      seen.add(lot.id);
      if (!lot.component_id) continue;
      const qty = Number(lot.quantity_available ?? 0);
      if (!Number.isFinite(qty) || qty < 0) throw new Error("Invalid lot quantity");
      const key = byLocation ? lot.component_id + "::" + (lot.location_id ?? "unknown") : lot.component_id;
      const row = totals.get(key) ?? { released: 0, held: 0, rejected: 0 };
      row[lotStockBucket(lot.quality_status)] += qty;
      totals.set(key, row);
    }
  } while (seen.size < expected);
  return totals;
}

export function matchesLotFilter(filter: string, row?: LotTotals) {
  if (filter === "all") return true;
  if (!row) return false;
  if (filter === "released_only") return row.released > 0;
  if (filter === "quality_hold") return row.held > 0;
  return filter === "quarantined" && row.rejected > 0;
}

export function issueLimit(lots: Map<string, LotTotals>, component: string, location: string, physical: number) {
  const row = lots.get(component + "::" + location);
  const unknown = lots.get(component + "::unknown");
  if (!row || !Number.isSafeInteger(physical) || (unknown && (unknown.held || unknown.rejected))) return 0;
  return Math.max(0, Math.floor(Math.min(row.released, physical - row.held - row.rejected)));
}
