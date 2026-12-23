/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { HiringSummary } from "./HiringSummary";
import type { HrApplication } from "@/lib/hr";

afterEach(cleanup);

it("counts stages and preserves unrecognized stages", () => {
  const applications = ["applied","applied","interview","custom"].map(stage => ({stage}) as HrApplication);
  render(<HiringSummary applications={applications} />);
  expect(screen.getByText("4 applications in the selected opening scope · All stages, before search filters")).toBeTruthy();
  expect(screen.getByText("applied · 2")).toBeTruthy();
  expect(screen.getByText("interview · 1")).toBeTruthy();
  expect(screen.getByText("custom · 1")).toBeTruthy();
  expect(screen.getByText("hired · 0")).toBeTruthy();
});


it("explains an empty opening without implying any hires", () => {
  render(<HiringSummary applications={[]} />);
  expect(screen.getByText("No applications in this opening scope yet.")).toBeTruthy();
  expect(screen.getByText("hired · 0")).toBeTruthy();
});
