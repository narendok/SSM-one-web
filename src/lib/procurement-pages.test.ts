import { beforeEach, expect, it, vi } from "vitest";
import { fetchGrns, fetchPurchaseOrders } from "./procurement";

const mock = vi.hoisted(() => ({ range: vi.fn(), eq: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
beforeEach(() => {
  vi.resetAllMocks();
  const query = { select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    eq: mock.eq.mockReturnThis(), range: mock.range };
  mock.from.mockReturnValue(query);
});
const line = (id: string) => ({ id, mpn: id });
const parent = (id: string, count = 2) => ({ id, inspections: [], inspection_count: [{ count: 0 }], items: [line("b")], item_count: [{ count }] });
function page(row: object, count = 1) {
  mock.range.mockResolvedValueOnce({ data: [row], count });
}

it("recovers capped PO lines in stable pages and sorts by part number", async () => {
  page(parent("po"));
  page(line("b"), 2);
  page(line("a"), 2);
  expect((await fetchPurchaseOrders())[0].items).toEqual([line("a"), line("b")]);
  expect(mock.eq.mock.calls).toEqual([["po_id","po"],["po_id","po"]]);
  expect(mock.range).toHaveBeenLastCalledWith(1,250);
});

it("preserves receipt filters across pages and restores missing lots for the right receipt", async () => {
  page(parent("first"), 2);
  page(line("a"), 2);
  page(line("b"), 2);
  page(parent("second",1), 2);
  const rows = await fetchGrns(undefined,"order");
  expect(rows.map(r => r.items?.length)).toEqual([2,1]);
  expect(mock.eq.mock.calls).toEqual([["po_id","order"],["grn_id","first"],["grn_id","first"],["po_id","order"]]);
  expect(mock.range).toHaveBeenLastCalledWith(1,250);
});

it("rejects changed counts or replaced lines during receipt recovery", async () => {
  page(parent("receipt"));
  page(line("a"), 3);
  await expect(fetchGrns("receipt")).rejects.toThrow("Incomplete");
  expect(mock.eq).toHaveBeenCalledWith("id","receipt");
  page(parent("receipt"));
  page(line("a"), 2);
  page(line("c"), 2);
  await expect(fetchGrns()).rejects.toThrow("Incomplete");
});

it("propagates a line access failure without returning a partial order", async () => {
  page(parent("po"));
  mock.range.mockResolvedValueOnce({ error: new Error("Denied") });
  await expect(fetchPurchaseOrders()).rejects.toThrow("Denied");
});

it("recovers inspection summaries only for the selected GRN", async () => {
  const pending = { id: "a", status: "PENDING" };
  const rejected = { id: "b", status: "REJECTED" };
  page({ ...parent("grn",1), inspections: [pending], inspection_count: [{count:2}] });
  page(pending, 2);
  page(rejected, 2);
  expect((await fetchGrns("grn"))[0].inspections).toEqual([pending,rejected]);
  expect(mock.from).toHaveBeenLastCalledWith("incoming_inspections");
  expect(mock.eq.mock.calls).toEqual([["id","grn"],["grn_id","grn"],["grn_id","grn"]]);
});
