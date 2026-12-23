import {expect,it} from "vitest";
import {summarizeProjectExpenses} from "./project-expense-summary";
it("keeps currencies and approval states separate", () => {
  expect(summarizeProjectExpenses([
    {id:"1",amount:100,currency:"INR",status:"APPROVED"},
    {id:"2",amount:20,currency:"USD",status:"SUBMITTED"},
    {id:"3",amount:50,currency:"INR",status:"REJECTED"},
  ])).toEqual([{currency:"INR",approved:100,pending:0,count:2},{currency:"USD",approved:0,pending:20,count:1}]);
  expect(() => summarizeProjectExpenses([{id:"x",amount:"unknown",currency:"INR",status:"APPROVED"}])).toThrow();
});
