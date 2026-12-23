import { useEffect, useState } from "react";

type Milestone = Record<string,unknown>;
export const buckets = ["Approved overdue","Approved today","Approved upcoming","Approved without date","Blocked"] as const;

export function paymentBucket(row:Milestone, today:string) {
  if (row.status==="BLOCKED") return "Blocked";
  if (row.status!=="APPROVED") return null;
  const due=row.due_date;
  if(typeof due!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) ||
     new Date(due).toISOString().slice(0,10)!==due) return "Approved without date";
  return due<today ? "Approved overdue" : due===today ? "Approved today" : "Approved upcoming";
}

export function totals(rows:Milestone[]) {
  const amounts=new Map<string,{value:bigint;scale:number}>();
  let missing=0;
  for(const row of rows){
    const currency=typeof row.currency==="string" ? row.currency.trim().toUpperCase() : "";
    const parsed=/^(\d+)(?:\.(\d+))?$/.exec(String(row.amount));
    if(!/^[A-Z]{3}$/.test(currency) || !parsed){missing++;continue;}
    const digits=parsed[2]??"";
    const previous=amounts.get(currency)??{value:BigInt(0),scale:0};
    const scale=Math.max(previous.scale,digits.length);
    const value=previous.value*BigInt(10)**BigInt(scale-previous.scale)+BigInt(parsed[1]+digits.padEnd(scale,"0"));
    amounts.set(currency,{value,scale});
  }
  const labels=Array.from(amounts,([currency,{value,scale}])=>{
    const raw=value.toString().padStart(scale+1,"0");
    return currency+" "+(scale ? raw.slice(0,-scale)+"."+raw.slice(-scale) : raw);
  }).sort();
  if(missing) labels.push(missing+" amount(s) excluded");
  return labels.join(" · ");
}

export function usePaymentDay(enabled:boolean){
  const day=()=>new Date().toISOString().slice(0,10);
  const [today,setToday]=useState(day);
  useEffect(()=>{
    if(!enabled) return;
    const timer=setInterval(()=>setToday(day()),60000);
    return ()=>clearInterval(timer);
  },[enabled]);
  return today;
}

export function PaymentSummary({rows,today,selected,choose}:{
  rows:Milestone[];today:string;selected:string;choose:(key:string)=>void;
}){
  return <section aria-label="Payment schedule" className="space-y-2">
    <p className="text-sm text-muted-foreground">{rows.length} accessible milestones in the current selection · {today} UTC · GST-exclusive amounts by currency. Approval does not confirm payment.</p>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {buckets.map(bucket=>{
        const matches=rows.filter(row=>paymentBucket(row,today)===bucket);
        return <button type="button" key={bucket} aria-pressed={selected===bucket}
          className="space-y-1 rounded-lg border p-3 text-left hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
          onClick={()=>choose(selected===bucket?"":bucket)}>
          <span className="block text-sm">{bucket}</span>
          <strong className={matches.length && (bucket==="Approved overdue" || bucket==="Blocked") ? "text-xl text-destructive":"text-xl"}>{matches.length}</strong>
          <span className="block break-words text-xs">{totals(matches)}</span>
        </button>;
      })}
    </div>
    {selected && <button className="text-sm text-primary underline" onClick={()=>choose("")}>Clear schedule filter</button>}
  </section>;
}
