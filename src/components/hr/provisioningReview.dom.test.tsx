/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { provisioningReview } from "@/lib/hr-provisioning";

afterEach(cleanup);
it("provides role-specific review and supervised baseline for known departments", () => {
  const review = provisioningReview(" ehw ");
  expect(review).toHaveLength(2);
  expect(review[0].description).toContain("EHW");
  expect(review[0].description).toContain("actual custody");
  expect(review[1].description).toContain("TRAINEE_SUPERVISED");
});
it("requests a role review for unknown departments", () => {
  expect(provisioningReview("UNKNOWN")[0].description).toContain("Confirm the role and station");
});
