import { expect, it } from "vitest";
import { requestTotals } from "./request-totals";

it("includes all pages and keeps currencies separate", async () => {
  const rows = Array.from({length: 55}, (_, i) => ({id:String(i),currency:i ? "INR" : "USD",amount:"0.10"}));
  expect(await requestTotals(async start => ({ data: rows.slice(start,start+17), count:55,error:null })))
    .toEqual({count:55, amounts:[["INR",5.4],["USD",0.1]]});
});
it("rejects a partial register", async () => {
  await expect(requestTotals(async () => ({data:[],count:5,error:null}))).rejects.toThrow();
});
