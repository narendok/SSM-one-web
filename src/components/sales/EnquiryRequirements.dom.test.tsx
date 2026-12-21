/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { EnquiryRequirements } from "./EnquiryRequirements";
import labels from "./intake-labels.json";

afterEach(cleanup);

it("keeps display metadata synchronized with every wizard ID without example defaults", () => {
  const source = readFileSync("public/auto-guided-requirement-wizard.html", "utf8");
  const rows: Array<{ id: string; name: string; cat: string; unit: string }> = JSON.parse(
    source.match(/const AUTOMOTIVE_MASTER_700 = (\[.*?\]);/)![1],
  );
  expect(rows.length).toBe(699);
  expect(Object.keys(labels)).toHaveLength(rows.length);
  expect(labels).toEqual(
    Object.fromEntries(rows.map(({ id, name, cat, unit }) => [id, { name, cat, unit }])),
  );
});

it("shows stored values with catalogue questions and preserves source and unknown IDs", () => {
  const summary =
    "Pilot\n\nSelected Master Parameters (2):\nINT-0047: 24 V\nINT-9999: Manual\n\nAdditional Guided Details:\n- Outdoor";
  render(<EnquiryRequirements summary={summary} />);
  const table = within(screen.getByRole("table"));
  expect(table.getByText("24 V")).toBeTruthy();
  expect(table.getByText(/nominal voltage/)).toBeTruthy();
  expect(table.getByText("Manual")).toBeTruthy();
  expect(table.getByText(/Unmapped/)).toBeTruthy();
  for (const value of ["24 V", "INT-0047", "Electrical supply", "voltage"]) {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    expect(table.queryByText("Manual")).toBeNull();
    expect(table.getByText("24 V")).toBeTruthy();
  }
  expect(screen.getByText("Original enquiry text").nextElementSibling?.textContent).toEqual(
    summary,
  );
});

it("preserves malformed selections without inventing rows", () => {
  render(<EnquiryRequirements summary={"Selected Master Parameters (2):\nINT-0047: 12 V"} />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByText(/12 V/)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
