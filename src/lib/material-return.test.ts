/** @vitest-environment jsdom */
import { expect, it, vi, beforeEach } from "vitest";
import { pendingReturn, postReturn } from "./material-return";

const row = { _assignment_id: crypto.randomUUID(), _quantity: 2, _idempotency_key: crypto.randomUUID() };
const confirmed = { data: { assignment_id: row._assignment_id, return_number: "RET-1" }, error: null };
beforeEach(() => sessionStorage.clear());

it("retains only the interrupted item and refuses changed quantities, keys and lots", async () => {
  const second = { ...row, _assignment_id: crypto.randomUUID(), _idempotency_key: crypto.randomUUID(), _lot_id: crypto.randomUUID() };
  const send = vi.fn().mockResolvedValueOnce(confirmed).mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce({ data: { assignment_id: second._assignment_id, return_number: "RET-2" }, error: null });
  await postReturn(sessionStorage, "a", row, send);
  await expect(postReturn(sessionStorage, "a", second, send)).rejects.toThrow("lost");
  expect(pendingReturn(sessionStorage, "b")).toBeNull();
  const retry = pendingReturn(sessionStorage, "a")!;
  expect(retry).toEqual(second);
  for (const patch of [{ _quantity: 1 }, { _lot_id: crypto.randomUUID() }, { _idempotency_key: crypto.randomUUID() }]) {
    await expect(postReturn(sessionStorage, "a", { ...retry, ...patch }, send)).rejects.toThrow(/previous/);
  }
  expect(await postReturn(sessionStorage, "a", retry, send)).toBe("RET-2");
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[2]).toEqual(["post_selected_lot_return", second]);
  expect(pendingReturn(sessionStorage, "a")).toBeNull();
});

it("retains a mismatched receipt and clears a definitive rejection", async () => {
  await expect(postReturn(sessionStorage, "a", row, async () => ({
    data: { assignment_id: "other", return_number: "RET-3" }, error: null,
  }))).rejects.toThrow(/receipt/);
  expect(pendingReturn(sessionStorage, "a")).toEqual(row);
  await expect(postReturn(sessionStorage, "a", row, async () => ({
    data: null, error: { code: "22023", message: "Invalid quantity" },
  }))).rejects.toThrow(/Invalid/);
  expect(pendingReturn(sessionStorage, "a")).toBeNull();
});
