import { afterEach, describe, expect, it, vi } from "vitest";
import { isOverdue, type PurchaseOrder } from "./procurement";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("purchase order delivery dates", () => {
  afterEach(() => vi.useRealTimers());

  it("flags past delivery dates only for orders awaiting a vendor delivery", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 0, 30));
    const order = (status: PurchaseOrder["status"], date: string) =>
      ({ status, expected_delivery_date: date }) as PurchaseOrder;

    expect(isOverdue(order("DRAFT", "2026-09-23"))).toBe(false);
    expect(isOverdue(order("RECEIVED", "2026-09-23"))).toBe(false);
    expect(isOverdue(order("SENT", "2026-09-24"))).toBe(false);
    expect(isOverdue(order("SENT", "2026-09-23"))).toBe(true);
    expect(isOverdue(order("PARTIALLY_RECEIVED", "2026-09-23"))).toBe(true);
  });
});
