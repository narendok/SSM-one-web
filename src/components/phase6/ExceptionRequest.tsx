import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {PermissionGate} from "@/components/PermissionGate";
import {Button} from "@/components/ui/button";

type Props = { actor:string; reservation:string; document:string; policy:string; result:string };
type Response<T> = PromiseLike<{data:T|null;error:unknown}>;
type Query = {eq(key:string,value:string):Query;maybeSingle():Response<{id:string;reason:string;requester:string}>};
const db = supabase as unknown as {
  from(table:"ap_exception_requests"):{select(fields:string):Query};
  rpc(name:"request_ap_exception",args:Record<string,string>):Response<string>;
};

export function ExceptionRequest({actor,reservation,document,policy,result}:Props) {
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const request=useQuery({
    queryKey:["ap-exception",actor,reservation,document,policy,result],retry:false,gcTime:0,
    queryFn:async()=>{
      const {data,error}=await db.from("ap_exception_requests").select("id,reason,requester")
        .eq("reservation_id",reservation).eq("document_revision",document)
        .eq("policy_revision",policy).eq("review_result",result).maybeSingle();
      if(error) throw new Error("Request unavailable");
      return data;
    },
  });
  async function submit(){
    if(!reason.trim() || busy || request.isFetching || !request.isSuccess || request.data) return;
    setBusy(true); setFailed(false);
    try {
      const {data,error}=await db.rpc("request_ap_exception",{p_reservation:reservation,p_document:document,
        p_policy:policy,p_result:result,p_reason:reason.trim()});
      const saved=await request.refetch();
      if(error || !data || !saved.isSuccess || saved.data?.id!==data || saved.data.requester!==actor ||
         saved.data.reason!==reason.trim()) setFailed(true);
    } catch {setFailed(true);} finally {setBusy(false);}
  }
  return <div className="space-y-2">
    {failed && <p role="alert">Submission not confirmed. Check the recorded request before retrying.</p>}
    {request.isError ? <Button type="button" onClick={()=>void request.refetch()}>Retry request lookup</Button>
      : request.isPending ? <p>Checking request…</p>
      : request.data ? <div className="break-words"><p>Exception request · {request.data.id}</p>
        <p>{request.data.reason}</p><p>Payment remains on hold.</p></div>
      : <PermissionGate permission="finance.edit">
        <label className="block">Reason for exception
          <textarea className="block w-full rounded border bg-background p-2" maxLength={2000}
            value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} />
        </label>
        <p>Records a request only. Approval routing and payment remain pending.</p>
        <Button type="button" size="sm" disabled={!reason.trim() || busy || request.isFetching}
          onClick={()=>void submit()}>Record exception request</Button>
      </PermissionGate>}
  </div>;
}
