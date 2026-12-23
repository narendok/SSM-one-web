import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from "@/components/ui/dialog";

const evidence = z.array(z.object({
  reservation:z.string(), invoice:z.string(), policy:z.string(), decision:z.string(),
  reviewer:z.string(), outcome:z.string(), exception:z.string().nullable(),
  amount:z.number(), currency:z.string(),
  source:z.object({
    invoice_ref:z.string(), line_ref:z.string(), units:z.number(), unit_price:z.number(),
    tax:z.number(), approved_tax:z.number(), tax_revision:z.string(), po:z.string(),
    grn:z.string(), inspection:z.string(), qa_reviewer:z.string(), verified_by:z.string(),
  }).optional(),
  exception_source:z.object({reason:z.string(),requester:z.string()}).nullish(),
})).min(1);
const events = z.array(z.object({
  event_id:z.string(), milestone_id:z.string(), actor:z.string(), recorded_at:z.string(),
  event_type:z.enum(["APPROVED","PAID"]), notes:z.string().nullable(),
  payment_reference:z.string().nullable(), evidence,
}));
type HistoryQuery = PromiseLike<{ data:unknown; error:unknown; count:number|null }> & {
  order(field:string,opts:{ascending:boolean}):HistoryQuery;
};
const db = supabase as unknown as { from(name:"ap_milestone_history"):{
  select(fields:string,opts:{count:"exact"}):{eq(field:"milestone_id",value:string):HistoryQuery}
}};
const time = (stamp:string|null) => stamp && Number.isFinite(Date.parse(stamp))
  ? new Date(stamp).toLocaleString() : "Not recorded";

export function MilestoneEvidence({actor,id}:{actor:string;id:string}) {
  const [open,setOpen] = useState(false);
  const historyEnabled = import.meta.env.VITE_AP_MILESTONE_HISTORY_ENABLED === "true";
  const current = useQuery({
    queryKey:["milestone-evidence",actor,id], enabled:open, gcTime:0, staleTime:0, retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.from("payment_milestones")
        .select("id,milestone_type,amount,currency,status,approved_at,approved_by,approval_notes")
        .eq("id",id).maybeSingle();
      if(error || !data || data.id!==id) throw new Error("Milestone unavailable");
      return data;
    },
  });
  const history = useQuery({
    queryKey:["milestone-history",actor,id], enabled:open && historyEnabled && current.isSuccess,
    retry:false, gcTime:0, staleTime:0,
    queryFn:async()=>{
      const {data,error,count}=await db.from("ap_milestone_history")
        .select("event_id,milestone_id,actor,recorded_at,event_type,notes,payment_reference,evidence",{count:"exact"})
        .eq("milestone_id",id).order("recorded_at",{ascending:false}).order("event_id",{ascending:false});
      const parsed=events.safeParse(data);
      if(error || !parsed.success || count!==parsed.data.length || parsed.data.some(row=>row.milestone_id!==id))
        throw new Error("Incomplete history");
      return parsed.data;
    },
  });
  const row=current.data;
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button type="button" size="sm" variant="link" onClick={()=>setOpen(true)}>View evidence</Button>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Payment evidence</DialogTitle>
        <DialogDescription>Read-only milestone details. A recorded payment is not bank confirmation.</DialogDescription>
      </DialogHeader>
      {current.isFetching || current.isPending ? <p>Loading milestone…</p> :
        current.isError || !row ? <p role="alert">Milestone unavailable. <Button variant="link" onClick={()=>void current.refetch()}>Retry</Button></p> :
        <div className="space-y-3 break-words text-sm">
          <h3 className="font-medium">{row.milestone_type} · {row.currency} {row.amount} · {row.status}</h3>
          <p>Approval date · {time(row.approved_at)}</p>
          <p>Approver ID · {row.approved_by || "Not recorded"}</p>
          <p className="whitespace-pre-wrap">Current decision notes · {row.approval_notes || "Not recorded"}</p>
          {!historyEnabled ? <p className="text-muted-foreground">Only the current record is available. Earlier notes may have changed.</p> :
            history.isFetching || history.isPending ? <p>Checking history…</p> :
            history.isError ? <p role="alert">Complete history unavailable. <Button variant="link" onClick={()=>void history.refetch()}>Retry history</Button></p> :
            !history.data.length ? <p>No visible invoice-linked events for this milestone.</p> :
            <ol className="space-y-3">{history.data.map(event=>
              <li key={event.event_id} className="space-y-1 rounded-md border p-3">
                <h4 className="font-medium">{event.event_type} · {time(event.recorded_at)}</h4>
                <p>Milestone amount · {event.evidence[0].currency} {event.evidence[0].amount}</p>
                <p>Recorded by · {event.actor}</p>
                {event.event_type==="PAID" && <p>Payment reference · {event.payment_reference || "Not recorded"}</p>}
                {event.notes && <p className="whitespace-pre-wrap">{event.notes}</p>}
                {event.evidence.map(item=><details key={item.reservation}>
                  <summary className="cursor-pointer text-primary">{item.outcome.replaceAll("_"," ")} · Reservation {item.reservation.slice(0,8)}</summary>
                  <p>Invoice revision · {item.invoice}</p><p>Policy revision · {item.policy}</p>
                  {item.source ? <div className="space-y-1 break-words rounded bg-muted p-2">
                    <p>Invoice {item.source.invoice_ref} · Line {item.source.line_ref}</p>
                    <p>{item.source.units} units × {item.currency} {item.source.unit_price}</p>
                    <p>Invoice tax {item.source.tax} · Approved tax {item.source.approved_tax}</p>
                    <p>Tax revision · {item.source.tax_revision}</p>
                    <p>PO · {item.source.po}</p><p>GRN · {item.source.grn}</p>
                    <p>Inspection · {item.source.inspection}</p><p>QA reviewer · {item.source.qa_reviewer}</p>
                    <p>Invoice verifier · {item.source.verified_by}</p>
                  </div> : <p>Detailed source snapshot unavailable for this event.</p>}
                  {item.exception_source && <p className="whitespace-pre-wrap break-words">Exception requested by {item.exception_source.requester} · {item.exception_source.reason}</p>}
                  <p>Reservation · {item.reservation}</p><p>Decision · {item.decision}</p>
                  <p>Reviewer · {item.reviewer}</p>{item.exception && <p>Exception · {item.exception}</p>}
                </details>)}
              </li>)}</ol>}
        </div>}
    </DialogContent>
  </Dialog>;
}
