import { expect, it } from "vitest";
import { dispatchReadback, productionWriteError } from "./dispatch-readback";
const saved = { id: "a", customerId: "c", tracking: "T", unitIds: ["1", "2"] };
const row = {
  id: "a",
  customer_id: "c",
  tracking_reference: "T",
  status: "DISPATCHED",
  units: [{ production_unit_id: "2" }, { production_unit_id: "1" }],
};
it("requires the same shipment, customer, tracking and unique unit set", () => {
  expect(dispatchReadback(saved, row)).toBe("confirmed");
  expect(dispatchReadback(saved)).toBe("unavailable");
  expect(dispatchReadback(saved, { ...row, id: "other" })).toBe("unavailable");
  expect(dispatchReadback(saved, { ...row, status: "DRAFT" })).toBe("pending");
  for (const patch of [
    { customer_id: "other" },
    { tracking_reference: "other" },
    { units: [row.units[0]] },
    { units: [row.units[1], row.units[1]] },
  ])
    expect(dispatchReadback(saved, { ...row, ...patch })).toBe("mismatch");
});
it("distinguishes database permission errors from unavailable routines", () => {
  expect(productionWriteError({ code: "42501", message: "error" }, "")).toContain("permissions");
  expect(productionWriteError({ code: "PGRST202", message: "error" }, "")).toContain(
    "database function",
  );
});
