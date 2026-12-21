import { it,expect } from "vitest";
import { totals,paymentBucket } from "./PaymentSummary";

it.each([
 ["APPROVED","2026-09-09","Approved overdue"],
 ["APPROVED","2026-09-10","Approved today"],
 ["APPROVED","2026-09-11","Approved upcoming"],
 ["APPROVED",null,"Approved without date"],
 ["APPROVED","2026-02-30","Approved without date"],
 ["PAID","2026-09-09",null],["CANCELLED","2026-09-11",null],
 ["BLOCKED","2026-09-09","Blocked"]
])("classifies %s due %s", (status,due_date,expected)=>{
  expect(paymentBucket({status,due_date},"2026-09-10")).toBe(expected);
});
it("keeps currencies separate and reports excluded amounts",()=>{
 expect(totals([{amount:0.1,currency:"INR"},{amount:0.2,currency:"inr"},
  {amount:"1.005",currency:"USD"},{amount:null,currency:"INR"},{amount:10,currency:null}]))
 .toBe("INR 0.3 · USD 1.005 · 2 amount(s) excluded");
});
