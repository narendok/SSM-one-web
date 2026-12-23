import {it,expect} from "vitest";
import {matchesOrderQueue,reviewStatuses} from "./purchase-queues";
it("distinguishes open orders from orders ready for receipt",()=>{
 const rows=["DRAFT","SENT","PARTIALLY_RECEIVED","RECEIVED","CANCELLED"];
 const selected=(q:string)=>rows.filter(s=>matchesOrderQueue(s,q));
 expect(selected("open")).toEqual(rows.slice(0,3));
 expect(selected("receiving")).toEqual(rows.slice(1,3));
 expect(selected("all")).toEqual(rows);
 expect(selected("RECEIVED")).toEqual(["RECEIVED"]);
 expect(reviewStatuses).toEqual(["SUBMITTED","UNDER_REVIEW","PENDING_APPROVAL"]);
});
