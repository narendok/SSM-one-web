/** @vitest-environment jsdom */
import { expect, it } from "vitest";
import { issueSchema, issueSlot, rememberIssue, validateIssueItems } from "./material-issue";
const item = { component_id: crypto.randomUUID(), location_id: crypto.randomUUID(), quantity: 3 };
const balances = new Map([[item.component_id + "::" + item.location_id, 5]]);
it("checks combined demand per location and rejects fractional or unavailable stock", () => {
  expect(() => validateIssueItems([item, item], balances)).toThrow();
  expect(() => validateIssueItems([{ ...item, quantity: 1.5 }], balances)).toThrow();
  expect(() => validateIssueItems([item], new Map())).toThrow();
  expect(() => validateIssueItems([item, { ...item, quantity: 2 }], balances)).not.toThrow();
});
it("recovers the original payload by user without replacing it on edits or a second request", () => {
  const issue = { _assignee_id: crypto.randomUUID(), _project_id: null, _project_name: null, _notes: "Pilot",
    _items: [item], _idempotency_key: crypto.randomUUID() };
  rememberIssue(sessionStorage, "a", issue);
  const restored = issueSchema.parse(JSON.parse(sessionStorage.getItem(issueSlot("a"))!));
  expect(restored).toEqual(issue);
  rememberIssue(sessionStorage, "a", restored);
  expect(sessionStorage.getItem(issueSlot("b"))).toBeNull();
  for (const patch of [{ _notes: "change" }, { _idempotency_key: crypto.randomUUID() }, { _items: [] }]) {
    expect(() => rememberIssue(sessionStorage, "a", { ...issue, ...patch })).toThrow();
  }
  expect(JSON.parse(sessionStorage.getItem(issueSlot("a"))!)).toEqual(issue);
});
