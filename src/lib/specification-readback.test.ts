import { expect, it, vi } from "vitest";
import { checkSpecification, readbackWarning } from "./specification-readback";

const row = { id: "INT-0047", value: "24 V", unit: "V" };
const expected = { requirementSummary: "Pilot", guidedParameters: [row] };
const read = (specification_data: unknown) => async () => ({ data: { specification_data }, error: null });

it("compares the full snapshot independently of JSONB key order", async () => {
  expect(await checkSpecification(expected, read({
    guidedParameters: [{ unit: "V", value: "24 V", id: row.id }], requirementSummary: "Pilot",
  }))).toBe("confirmed");
});
it.each([[], [{ ...row, value: "12 V" }], [{ ...row, unit: "mV" }], [row, row]])("detects changed rows %#", async (...rows) => {
  expect(await checkSpecification(expected, read({ ...expected, guidedParameters: rows }))).toBe("mismatch");
});
it("returns a reconciliation warning on denied or lost reads", async () => {
  const failed = vi.fn().mockRejectedValue(new Error("offline"));
  expect(await checkSpecification(expected, failed)).toBe("unavailable");
  expect(failed).toHaveBeenCalledTimes(1);
  expect(await checkSpecification(expected, async () => ({ data: null, error: null }))).toBe("unavailable");
  expect(readbackWarning({ specificationNumber: "SPEC-9", versionNumber: 3, readback: "unavailable" }))
    .toMatch(/SPEC-9 rev 3 saved.*Do not submit again/);
});
