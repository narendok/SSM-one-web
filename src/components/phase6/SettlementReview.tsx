import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const assignment = z.object({
  assignment: z.string().uuid(), matrix: z.string().uuid(),
  details: z.object({
    reservation: z.string(), document: z.string(), policy: z.string(), result: z.string(),
    milestone: z.string(), amount: z.number(), currency: z.string(), invoice: z.string(),
    line: z.string(), units: z.number(), unit_price: z.number(), po_price: z.number(),
    tax: z.number(), approved_tax: z.number(), reason: z.string().nullable(),
  }),
});
type Response = PromiseLike<{ data: unknown; error: unknown }>;
const db = supabase as unknown as {
  rpc(name: "current_ap_assignment", args: {p_reservation:string}): Response;
  rpc(name: "clear_ap_assignment", args: {p_reservation:string; p_assignment:string; p_matrix:string}): Response;
};

export function SettlementReview({actor,reservation,document,policy,result}: {
  actor:string; reservation:string; document:string; policy:string; result:string;
}) {
  const client = useQueryClient();
  const key = ["ap-assignment",actor,reservation,document,policy,result];
  const review = useQuery({
    queryKey:key, retry:false, gcTime:0, staleTime:0,
    queryFn:async()=>{
      const response = await db.rpc("current_ap_assignment",{p_reservation:reservation});
      const parsed = assignment.array().max(1).safeParse(response.data);
      if (response.error || !parsed.success) throw new Error("Assignment unavailable");
      const row = parsed.data[0];
      if (!row) return null;
      const d = row.details;
      if (d.reservation!==reservation || d.document!==document || d.policy!==policy || d.result!==result)
        throw new Error("Refresh the invoice line");
      return row;
    },
  });
  const clear = useMutation({
    retry:false,
    mutationFn:async(row:z.infer<typeof assignment>)=>{
      const response = await db.rpc("clear_ap_assignment",{p_reservation:reservation,p_assignment:row.assignment,p_matrix:row.matrix});
      if (response.error || response.data!==row.assignment) throw new Error("Clearance not confirmed. Recheck the assignment.");
    },
    onSettled:async()=>{ await client.invalidateQueries({queryKey:key}); },
  });
  const row = review.data;
  if (clear.isSuccess) return <p>Review recorded. Payment approval remains separate.</p>;
  if (review.isError) return <p role="alert">Could not confirm assignment. Keep on hold.</p>;
  if (review.isFetching || review.isPending) return <p>Checking review assignment…</p>;
  if (!row) return <p>No pending clearance assigned to you.</p>;
  const d = row.details;
  return <section className="space-y-2 rounded border p-3 text-sm">
    <h4 className="font-medium">Assigned invoice review · {d.invoice} / {d.line}</h4>
    <p>{d.units} units · Unit price {d.unit_price} · PO price {d.po_price}</p>
    <p>Tax {d.tax} · Approved tax {d.approved_tax}</p>
    {d.reason && <p className="whitespace-pre-wrap break-words">Exception reason · {d.reason}</p>}
    <p className="break-all">Milestone {d.milestone} · {d.currency} {d.amount}</p>
    <p className="break-all">Approval matrix · {row.matrix}</p>
    {clear.isError && <p role="alert">{clear.error.message}</p>}
    <Button type="button" size="sm" disabled={clear.isPending} onClick={()=>clear.mutate(row)}>
      {d.reason ? "Clear reviewed exception" : "Clear reviewed line"}
    </Button>
    <p>Leave on hold if unresolved. This action does not authorize payment.</p>
  </section>;
}
