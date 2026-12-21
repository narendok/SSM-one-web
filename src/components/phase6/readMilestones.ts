import {supabase} from "@/integrations/supabase/client";

export async function readMilestones(status?:string, order?:string, signal?:AbortSignal) {
  const page = async (offset:number) => {
    let query = supabase.from("payment_milestones")
      .select("id,vendor_id,po_id,milestone_type,amount,currency,due_date,status,approved_by,approved_at,purchase_order:purchase_orders!payment_milestones_po_id_fkey(po_number),vendor:vendors!payment_milestones_vendor_id_fkey(name)",{count:"exact"})
      .order("created_at",{ascending:false}).order("id",{ascending:false})
      .range(offset,offset+499);
    if(status) query=query.eq("status",status);
    if(order) query=query.eq("po_id",order);
    if(signal) query=query.abortSignal(signal);
    const {data,count,error}=await query;
    if(error || !data || count===null) throw new Error("Unable to confirm milestone count.");
    return {data,count};
  };
  return collectPages(page);
}

export async function collectPages<T extends {id:string}>(page:(offset:number)=>Promise<{data:T[];count:number}>) {
  const rows:T[]=[];
  const seen=new Set<string>();
  let total:number|undefined;
  do {
    const {data,count}=await page(rows.length);
    total??=count;
    if(!Number.isSafeInteger(count) || count!==total || rows.length+data.length>total ||
      (!data.length && rows.length<total)) throw new Error("The milestone list changed. Refresh before reviewing totals.");
    for(const row of data){
      if(!row.id || seen.has(row.id)) throw new Error("Overlapping milestone pages. Refresh before reviewing totals.");
      seen.add(row.id);
      rows.push(row);
    }
  } while(rows.length<total);
  return rows;
}
