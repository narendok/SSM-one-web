/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FinanceMatchPreview } from "./FinanceMatchPreview";

afterEach(cleanup);

it("previews decimal allowances and clears stale results", () => {
  render(<FinanceMatchPreview />);
  const preview = screen.getByRole("button", { name: "Compare amounts" }) as HTMLButtonElement;
  const price = screen.getByLabelText("Unit price allowance");
  const tax = screen.getByLabelText("Tax allowance");
  expect(preview.disabled).toBe(true);
  fireEvent.change(price, { target: { value: "1.25" } });
  fireEvent.change(tax, { target: { value: "0.05" } });
  for (const label of ["PO unit price","Invoice unit price","Approved tax","Invoice tax"]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: "10" } });
  }
  fireEvent.click(preview);
  expect(screen.getByRole("status").textContent).toContain("1.25");
  fireEvent.change(price, { target: { value: "-1" } });
  expect(preview.disabled).toBe(true);
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.change(price, { target: { value: "0x10" } });
  expect(preview.disabled).toBe(true);
});

it.each([
  ["10.00", "10.10", "1.00", "1.10", "Within proposed allowances"],
  ["10.00", "10.11", "1.00", "1.10", "Review required"],
  ["10.00", "10.10", "1.00", "1.11", "Review required"],
])("compares boundary amounts %s %s %s %s", (po, invoice, approvedTax, invoiceTax, expected) => {
  render(<FinanceMatchPreview />);
  for (const [label, value] of [
    ["Unit price allowance","0.10"], ["Tax allowance","0.10"],
    ["PO unit price",po], ["Invoice unit price",invoice],
    ["Approved tax",approvedTax], ["Invoice tax",invoiceTax],
  ]) fireEvent.change(screen.getByLabelText(label), {target:{value}});
  fireEvent.click(screen.getByRole("button", {name:"Compare amounts"}));
  expect(screen.getByRole("status").textContent).toContain(expected);
});
