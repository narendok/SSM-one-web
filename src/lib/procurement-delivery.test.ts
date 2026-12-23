import { afterEach, describe, expect, it, vi } from "vitest";
import {
  purchaseDay,
  pendingLines,
  isOverdue,
  pendingQty,
  type PurchaseOrderItem,
  type PurchaseOrder,
} from "./procurement";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("purchase order delivery dates", () => {
  afterEach(() => vi.useRealTimers());

  it("flags past delivery dates only for orders awaiting a vendor delivery", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-23T19:00:00Z"));
    const order = (status: PurchaseOrder["status"], date: string) =>
      ({ status, expected_delivery_date: date }) as PurchaseOrder;

    expect(isOverdue(order("DRAFT", "2026-09-23"))).toBe(false);
    expect(isOverdue(order("RECEIVED", "2026-09-23"))).toBe(false);
    expect(isOverdue(order("SENT", "2026-09-24"))).toBe(false);
    expect(isOverdue(order("SENT", "2026-09-23"))).toBe(true);
    expect(isOverdue(order("PARTIALLY_RECEIVED", "2026-09-23"))).toBe(true);
  });
});

it("matches the GRN posting balance after accepted and rejected units", () => {
  const item = {
    quantity_ordered: 10,
    quantity_received: 4,
    quantity_rejected: 3,
    short_closed: false,
  } as PurchaseOrderItem;
  expect(pendingQty(item)).toBe(3);
  expect(pendingQty({ ...item, quantity_rejected: 6 })).toBe(0);
  expect(pendingQty({ ...item, short_closed: true })).toBe(0);
});
it("rolls delivery dates at India midnight and ignores completed lines", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-31T18:29:59Z"));
    expect(purchaseDay()).toBe("2026-12-31");
    vi.advanceTimersByTime(1000);
    expect(purchaseDay()).toBe("2027-01-01");
    const po = {
      status: "PARTIALLY_RECEIVED",
      expected_delivery_date: "2027-01-03",
      items: [{ quantity_ordered: 10, quantity_received: 4, quantity_rejected: 1 }],
    } as PurchaseOrder;
    expect(pendingLines([po])[0]).toMatchObject({ days: 2, pending: 5, overdue: false });
    expect(pendingLines([{ ...po, status: "RECEIVED" }])).toEqual([]);
    expect(pendingLines([{ ...po, expected_delivery_date: null }])[0].days).toBeNull();
    expect(pendingLines([po], "2027-01-04")[0].overdue).toBe(true);
    expect(isOverdue({ ...po, expected_delivery_date: "2026-12-30", items: [] })).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
