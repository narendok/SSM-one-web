import { expect, it } from "vitest";
import { onboardingDueState } from "./hr-onboarding-dates";
const today = new Date(2026, 8, 26, 12);
it.each([
  ["2026-09-25", "pending", "overdue"],
  ["2026-09-26", "pending", "today"],
  ["2026-09-27", "pending", "upcoming"],
  ["2026-09-25", "completed", "completed"],
  [null, "pending", "unscheduled"],
] as const)("classifies %s with status %s", (date, status, expected) => {
  expect(onboardingDueState(date, status, today)).toBe(expected);
});
