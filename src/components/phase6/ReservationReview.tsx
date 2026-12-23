import { SettlementReview } from "./SettlementReview";
import { ExceptionRequest } from "./ExceptionRequest";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const outcomes = {
  INVOICE_EVIDENCE_REQUIRED: "Verified invoice evidence required",
  POLICY_REVIEW: "Check the published policy and currency",
  INVOICE_MISMATCH: "Invoice and reserved line differ",
  SOURCE_REVIEW: "Check PO, receipt balance and QA decision",
  PRICE_AND_TAX_REVIEW: "Review both price and tax",
  PRICE_REVIEW: "Review unit price",
  TAX_REVIEW: "Review tax allocation",
  LINE_CHECKS_PASSED: "Line checks passed. Payment hold remains.",
};
type Review = { reservation_id:string; review_result:keyof typeof outcomes; policy_revision:string|null; document_revision:string|null };
type Query = { eq(column:string,value:string):Query; maybeSingle():PromiseLike<{data:Review|null;error:unknown}> };
const db = supabase as unknown as {from(name:"ap_line_review"):{select(fields:string):Query}};

export function ReservationReview({actor, order, item, reservation}: {
  actor:string; order:string; item:string; reservation:string;
}) {
  const review = useQuery({
    queryKey:["ap-line-review",actor,order,item,reservation],retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await db.from("ap_line_review")
        .select("reservation_id,review_result,policy_revision,document_revision")
        .eq("po_id",order).eq("receipt_item_id",item).eq("reservation_id",reservation).maybeSingle();
      if (error || !data || data.reservation_id!==reservation ||
        !Object.prototype.hasOwnProperty.call(outcomes,data.review_result) ||
        (data.review_result==="LINE_CHECKS_PASSED" && (!data.policy_revision || !data.document_revision)))
        throw new Error("Review unavailable");
      return data;
    },
  });
  return <div className="space-y-1">
    {review.isFetching || review.isPending ? <p>Checking invoice evidence…</p> :
      review.isError ? <p role="alert">Review unavailable. Keep on hold.</p> :
      <><p>{outcomes[review.data.review_result]}</p>
        {review.data.policy_revision && <p className="break-all">Policy revision · {review.data.policy_revision}</p>}
        {review.data.document_revision && <p className="break-all">Invoice revision · {review.data.document_revision}</p>}</>}
    {import.meta.env.VITE_AP_EXCEPTION_REQUESTS_ENABLED === "true" && review.isSuccess && !review.isFetching &&
      review.data.document_revision && review.data.policy_revision &&
      ["PRICE_REVIEW","TAX_REVIEW","PRICE_AND_TAX_REVIEW"].includes(review.data.review_result) &&
      <ExceptionRequest actor={actor} reservation={reservation} document={review.data.document_revision}
        policy={review.data.policy_revision} result={review.data.review_result} />}
    {import.meta.env.VITE_AP_MATRIX_ENABLED === "true" && review.isSuccess && !review.isFetching &&
      review.data.document_revision && review.data.policy_revision &&
      <SettlementReview key={reservation} actor={actor} reservation={reservation} document={review.data.document_revision}
        policy={review.data.policy_revision} result={review.data.review_result} />}
    <Button variant="link" type="button" disabled={review.isFetching} onClick={()=>void review.refetch()}>Recheck line</Button>
  </div>;
}
