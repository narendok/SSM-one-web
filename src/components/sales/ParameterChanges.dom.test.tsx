/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ParameterChanges } from "./ParameterChanges";

afterEach(cleanup);
it("shows a unit change without converting the saved number or inventing a historical unit", () => {
  const before = [{ id: "INT-0047", value: "0", unit: "mV", question: "Original voltage?" }];
  const rows = [{ id: "INT-0047", value: "0", included: true }];
  const view = render(<ParameterChanges before={before} rows={rows} />);
  expect(screen.getByText("Catalogue update · INT-0047")).toBeTruthy();
  expect(screen.getByText(/Original voltage.*mV/)).toBeTruthy();
  expect(screen.getByText(/nominal voltage.*V/)).toBeTruthy();
  expect(screen.getByText(/No conversion/)).toBeTruthy();
  expect(screen.getByText("New value · 0")).toBeTruthy();
  view.rerender(<ParameterChanges before={[{ id: "INT-0047", value: "0" }]} rows={rows} />);
  expect(screen.getByText(/Previous question and unit · Not recorded/)).toBeTruthy();
  expect(screen.queryByText(/No conversion/)).toBeNull();
});
it("omits unchanged rows and unselected additions", () => {
  const before = [
    { id: "INT-0047", value: "12", unit: "V", question: "What is the nominal voltage?" },
  ];
  render(
    <ParameterChanges
      before={before}
      rows={[
        { ...before[0], included: true },
        { id: "INT-0001", value: "no", included: false },
      ]}
    />,
  );
  expect(screen.queryByRole("region")).toBeNull();
});
