import { expect,it } from "vitest";
import { acceptedUnits, compareBill } from "./InvoiceLineReview";
const line = {id:"p", component_id:"part", quantity_ordered:10, unit_cost:1.23, mpn:"chip"};
function receipt(id:string,quantity:number,status="ACCEPTED"){
 return {id,items:[{id,po_item_id:"p",component_id:"part",quantity_received:quantity,
   checks:{grn_id:id,status,vendor_id:"v",disposition_by:"qa",disposition_at:"2026-09-01"}}]};
}
it("combines accepted units from multiple receipts and leaves held or rejected units out",()=>{
 expect(acceptedUnits(line,[receipt("a",2),receipt("b",3),receipt("c",2,"HOLD"),receipt("d",3,"REJECTED")],"v")).toBe(5);
});
it("blocks duplicate, mismatched and over-ordered receipts",()=>{
 expect(acceptedUnits(line,[receipt("a",2),receipt("a",2)],"v")).toBeNull();
 expect(acceptedUnits(line,[receipt("a",6),receipt("b",5)],"v")).toBeNull();
 expect(acceptedUnits(line,[receipt("a",6)],"other")).toBeNull();
});
it("allows partial bills only within the remaining accepted amount",()=>{
 expect(compareBill(10,"4","5","1.230",1.23)).toMatch(/after this line: 1/);
 expect(compareBill(10,"4","7","1",1.23)).toMatch(/exceeds remaining 6/);
 expect(compareBill(10,"11","1","1",1.23)).toMatch(/Prior bills exceed/);
 expect(compareBill(10,"","1","1",1.23)).toMatch(/Enter prior/);
 expect(compareBill(10,"0","0","1",1.23)).toMatch(/Enter prior/);
});
it("does not round a positive variance away",()=>{
 expect(compareBill(10,"0","1","1.23000000000000000001",1.23)).toMatch(/price exceeds/);
 expect(compareBill(10,"0","1","1e2",1.23)).toMatch(/Check/);
});
