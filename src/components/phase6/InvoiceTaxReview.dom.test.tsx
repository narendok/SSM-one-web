/** @vitest-environment jsdom */
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { compareInvoiceTotals, InvoiceTaxReview } from "./InvoiceTaxReview";
const order = { currency: "INR", tax_amount: 18, total_amount: 118 };
afterEach(cleanup);
it("compares partial and final invoices without assigning the whole PO tax to one bill", () => {
  render(<InvoiceTaxReview order={order} />);
  fireEvent.click(screen.getByText(/Invoice tax and totals/));
  screen.getAllByRole("textbox").forEach((input,i) =>
    fireEvent.change(input,{target:{value:["9","59","4.50","29.50"][i]}}));
  expect(screen.getByText("Tax remaining on PO: INR 4.50")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText("Tax below PO by INR 4.50")).toBeTruthy();
  expect(screen.getByText("Total below PO by INR 29.50")).toBeTruthy();
});
it("flags offsetting tax and net mismatches despite equal gross",()=>{
  expect(compareInvoiceTotals(order,["0","0","18.01","118"],true)).toEqual([
    "Tax exceeds PO by INR 0.01","Before tax below PO by INR 0.01","Total equals PO amount"]);
});
it("keeps decimals exact across prior invoices",()=>{
  expect(compareInvoiceTotals(order,["0.1","0.3","17.9","117.7"],true).every(s=>s.includes("equals"))).toBe(true);
});
it.each(["","-2","Infinity","1e2"])("rejects invalid prior input %s",prior=>{
  expect(compareInvoiceTotals(order,[prior,"0","18","118"],true)[0]).toMatch(/Enter all/);
});
it("checks for tax exceeding gross",()=>{
  expect(compareInvoiceTotals(order,["0","0","19","18"],false)[0]).toMatch(/Check/);
});
