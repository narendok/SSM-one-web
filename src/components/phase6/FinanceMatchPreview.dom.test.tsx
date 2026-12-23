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
