import { it, expect, vi } from "vitest";
import { iqcCutoff, iqcQueue } from "./iqcQueue";
function mock() {
  return { eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis() };
}
it("keeps the same receipt and inspection scope for an overdue query", () => {
  const q = mock();
  iqcQueue(q, "g", "i", iqcCutoff(Date.parse("2026-03-01T02:00:00+05:30")));
  expect(q.eq.mock.calls).toEqual([["grn_id","g"],["id","i"]]);
  expect(q.in).toHaveBeenCalledWith("status",["PENDING","HOLD"]);
  expect(q.lt).toHaveBeenCalledWith("created_at","2026-02-26T20:30:00.000Z");
});
it("keeps disposition history available outside quarantine mode", () => {
  const q = mock();
  iqcQueue(q, "g");
  expect(q.eq.mock.calls).toEqual([["grn_id","g"]]);
  expect(q.in).not.toHaveBeenCalled();
  expect(q.lt).not.toHaveBeenCalled();
});
