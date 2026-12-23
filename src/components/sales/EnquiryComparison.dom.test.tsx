/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { EnquiryComparison } from "./EnquiryComparison";

afterEach(cleanup);
const source = { id: "demo-id", enquiry_number: "DEMO-1", requirement_summary: "Selected Master Parameters (1):\nINT-0047: 24 V" };

it("distinguishes removed and newly selected parameters", () => {
  render(<EnquiryComparison sourceEnquiry={source} rows={[{id:"INT-0012",value:"India"}]} />);
  expect(screen.getByText("INT-0047 · Removed")).toBeTruthy();
  expect(screen.getByText("INT-0012 · Added")).toBeTruthy();
});

it("does not infer agreement or removal from missing or malformed data", () => {
  const view = render(<EnquiryComparison sourceEnquiry={source} />);
  expect(screen.getByText(/Cannot compare/)).toBeTruthy();
  view.rerender(<EnquiryComparison sourceEnquiry={{...source, requirement_summary:source.requirement_summary.replace("(1)", "(2)")}} rows={[]} />);
  expect(screen.getByText(/Cannot compare/)).toBeTruthy();
  view.rerender(<EnquiryComparison sourceEnquiry={source} rows={[{id:"INT-0047",value:"24 V"}]} />);
  expect(screen.getByText(/selected values match/)).toBeTruthy();
});
