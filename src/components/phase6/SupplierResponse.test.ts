import { expect, it } from "vitest";
import { supplierFollowUp } from "./SupplierResponse";
const now = Date.parse("2026-09-10T12:00:00Z");
const response = { root_cause: "Worn die", corrective_action: "Replace die" };
it("distinguishes overdue dates from seven-day review and due today", () => {
  expect(supplierFollowUp({ response_due_date: "2026-09-09" }, now)).toMatch(/Past due/);
  expect(supplierFollowUp({ response_due_date: "2026-09-10" }, now)).toMatch(/due today/);
  expect(supplierFollowUp({ created_at: "2026-09-03T12:00:00Z" }, now)).toMatch(/Awaiting response/);
  expect(supplierFollowUp({ created_at: "2026-09-03T11:59:59Z" }, now)).toMatch(/Purchase and QA/);
});
it("requires evidence, verifier and timestamp", () => {
  expect(supplierFollowUp(response, now)).toMatch(/Awaiting QA/);
  expect(supplierFollowUp({ status: "CLOSED" }, now)).toMatch(/Check/);
  const record = { ...response, verified_at: "2026-09-09", verified_by: "qa" };
  expect(supplierFollowUp(record, now)).toBe("Verification recorded");
  expect(supplierFollowUp({ ...record, root_cause: " " }, now)).toMatch(/Check/);
  expect(supplierFollowUp({ ...record, verified_at: "2026-09-11" }, now)).toMatch(/Check/);
});

it("prioritizes evidence and response completeness over deadline buckets", () => {
  const due = { response_due_date: "2026-09-10" };
  expect(supplierFollowUp({ ...due, ...response }, now)).toBe("Awaiting QA verification");
  expect(supplierFollowUp({ ...due, status: "CLOSED" }, now)).toBe("Check verification evidence");
  expect(supplierFollowUp({ response_due_date: "2026-02-31" }, now)).toBe("Awaiting response details");
  expect(supplierFollowUp(due, Date.parse("2026-09-11T00:00:00Z"))).toMatch(/Past due/);
});
