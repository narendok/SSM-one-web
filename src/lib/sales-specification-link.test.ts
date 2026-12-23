import { expect, it } from "vitest";
import { salesSpecificationLink } from "./sales-specification-link";

const opportunity = { id: "op", customer: { id: "c", legal_name: "Customer", customer_code: "C", is_sample: true } };
const spec = { id: "s", opportunity_id: "op", customer_id: "c", specification_number: "S", title: "Master", current_version: 1, status: "active" };

it("matches the customer even when another record comes first", () => {
  expect(salesSpecificationLink(opportunity, [{...spec, customer_id: "other"}, spec])).toEqual({ specification: spec, conflict: false });
});
it("does not choose between duplicate matching sources", () => {
  expect(salesSpecificationLink(opportunity, [spec, {...spec, id: "second"}])).toEqual({ specification: null, conflict: true });
});
it("blocks a missing or mismatched customer", () => {
  for (const customer of [null, {...opportunity.customer, id: "other"}])
    expect(salesSpecificationLink({...opportunity, customer}, [spec])).toEqual({ specification: null, conflict: true });
});
it("allows a first specification when only unrelated opportunities have records", () => {
  expect(salesSpecificationLink(opportunity, [{...spec, opportunity_id: "other"}])).toEqual({ specification: null, conflict: false });
});
