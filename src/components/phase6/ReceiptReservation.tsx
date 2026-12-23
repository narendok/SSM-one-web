import { ReservationReview } from "./ReservationReview";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PermissionGate } from "@/components/PermissionGate";

type Props = { actor:string; order:string; line:string; item:string; currency:string; received:number; ordered:number };
type Request = { p_request:string; p_order:string; p_item:string; p_invoice:string; p_units:number; p_price:string; p_currency:string };
type Entry = { id:string; receipt_item_id:string; invoice_ref:string; units:number; hold_reason:string; request_id:string; actor:string };
type Result<T> = PromiseLike<{data:T|null; error:{code?:string}|null; count?:number|null}>;
type Query = Result<Entry[]> & { eq(column:string,value:string):Query };
// Pending schema, always called as the current user.
const db = supabase as unknown as {
  from(table:"ap_receipt_reservations"):{select(fields:string,options:{count:"exact"}):Query};
  rpc(name:"reserve_ap_receipt",args:Request):Result<string>;
};

export function ReceiptReservation({actor,order,line,item,currency,received,ordered}:Props) {
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const pending = useRef(false);
  const last = useRef<Request | null>(null);
  const client = useQueryClient();
  const key = ["ap-reservations",actor,order,line];
  const ledger = useQuery({
    queryKey:key,enabled:open,retry:false,gcTime:0,staleTime:0,
    queryFn:async()=>{
      const {data,error,count} = await db.from("ap_receipt_reservations")
        .select("id,receipt_item_id,invoice_ref,units,hold_reason,request_id,actor",{count:"exact"})
        .eq("po_id",order).eq("line_id",line);
      if (error || !data || count!==data.length || data.some(r=>!Number.isSafeInteger(r.units)||r.units<=0))
        throw new Error("Incomplete reservation history");
      return data;
    },
  });
  const rows = ledger.data ?? [];
  const local = rows.filter(r=>r.receipt_item_id===item);
  const total = (entries:Entry[])=>entries.reduce((sum,r)=>sum+r.units,0);
  const remaining = Math.min(received-total(local),ordered-total(rows));
  async function submit(form:HTMLFormElement) {
    if (pending.current || ledger.isFetching || !ledger.isSuccess) return;
    const fields = new FormData(form);
    const value = (key:string)=>String(fields.get(key)??"").trim();
    const units = Number(value("units"));
    const invoice = value("invoice");
    const price = value("price");
    if (!invoice || !/^\d+$/.test(value("units")) || !Number.isSafeInteger(units) || units<=0 || units>remaining ||
        !/^\d+(\.\d+)?$/.test(price)) {
      setMessage("Check invoice reference, available whole units and non-negative price.");
      return;
    }
    if (local.some(r=>r.invoice_ref.toUpperCase()===invoice.toUpperCase())) {
      setMessage("Invoice already reserved for this receipt line.");
      return;
    }
    pending.current=true;
    setBusy(true);
    setMessage("");
    try {
      const prev=last.current;
      const request=prev && prev.p_invoice===invoice && prev.p_units===units && prev.p_price===price
        ? prev : {p_request:crypto.randomUUID(),p_order:order,p_item:item,p_currency:currency,p_units:units,p_price:price,p_invoice:invoice};
      last.current=request;
      const {data:id,error}=await db.rpc("reserve_ap_receipt",request);
      await client.invalidateQueries({queryKey:["ap-inbox",actor]});
      await client.invalidateQueries({queryKey:key,exact:true,refetchType:"none"});
      const result=await ledger.refetch();
      if(error || !id || !result.isSuccess || !result.data.some(r=>r.id===id && r.actor===actor &&
        r.request_id===request.p_request && r.receipt_item_id===item && r.units===units)) {
        setMessage("Reservation not confirmed. Review the ledger before retrying.");
        return;
      }
      form.reset();
      last.current=null;
      setMessage("Units reserved for review. No payment approved.");
    } catch {
      setMessage("Connection interrupted. Refresh the ledger before retrying.");
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }
  return <div className="md:col-span-3">
    <Button variant="outline" type="button" disabled={busy} aria-expanded={open} onClick={()=>setOpen(!open)}>Invoice reservations</Button>
    {open && <div className="mt-2 space-y-2">
      {message && <p role="status">{message}</p>}
      {ledger.isError ? <p role="alert">Complete ledger unavailable.</p>
        : ledger.isPending ? <p>Loading reservations…</p> : <>
          <p>Reserved on this receipt: {total(local)} · PO line reserved: {total(rows)} · Remaining before other adjustments: {remaining}</p>
          {local.map(r=><div key={r.id}><p>{r.invoice_ref} · {r.units} units · {r.hold_reason.replaceAll("_"," ")}</p>
            {import.meta.env.VITE_AP_LINE_REVIEW_ENABLED === "true" &&
              <ReservationReview actor={actor} order={order} item={item} reservation={r.id}/>}
          </div>)}
          {remaining>0 && <PermissionGate permission="finance.edit">
            <form className="grid gap-2 md:grid-cols-3" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
              <label>Supplier invoice reference<input className="block w-full rounded border bg-background p-2" name="invoice" maxLength={150} required /></label>
              <label>Reserve units<input className="block w-full rounded border bg-background p-2" name="units" inputMode="numeric" required /></label>
              <label>Invoice price ({currency})<input className="block w-full rounded border bg-background p-2" name="price" maxLength={40} inputMode="decimal" required /></label>
              <Button disabled={busy || ledger.isFetching}>Reserve for review</Button>
            </form>
          </PermissionGate>}
        </>}
      <Button type="button" variant="link" disabled={busy || ledger.isFetching} onClick={()=>void ledger.refetch()}>Refresh ledger</Button>
    </div>}
  </div>;
}
