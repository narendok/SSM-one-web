import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Receipt = {
  po_id: string; po_number: string; grn_id: string; grn_number: string; item_id: string;
  mpn: string; lot_number: string | null; accepted_at: string; accepted_units: number; remaining: number;
};
const db = supabase as unknown as {
  rpc(name: "pending_ap_receipts", args: {p_offset: number}): PromiseLike<{
    data: Receipt[] | null; error: {code?: string} | null;
  }>;
};

export function AcceptedReceipts() {
  const {user} = useAuth();
  return user ? <Inbox key={user.id} actor={user.id} /> : null;
}

function Inbox({actor}: {actor: string}) {
  const [offset,setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["ap-inbox",actor,offset], retry: false, gcTime: 0, refetchInterval: 60000,
    queryFn: async () => {
      const {data,error} = await db.rpc("pending_ap_receipts",{p_offset: offset});
      if (error?.code === "42501") throw new Error("Finance and receipt access are required.");
      if (error || !data) throw new Error("Could not confirm outstanding receipts.");
      return data;
    },
  });
  return <section className="mx-4 mt-4 space-y-3 rounded-lg border bg-card p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">QA accepted · awaiting invoice match</h2>
      <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => {
        if (offset) setOffset(0);
        else void query.refetch();
      }}>Refresh from first page</Button>
    </div>
    <p className="text-muted-foreground">New inspection handoffs with unreserved units, oldest first. Check the invoice, order and receipt before approval.</p>
    {query.isError ? <p role="alert">{query.error.message}</p>
      : !query.data ? <p>Checking receipts…</p>
      : !query.data.length ? <p>{offset ? "No more receipts." : "No outstanding handoffs."}</p>
      : <div className="divide-y">{query.data.slice(0,20).map(row =>
        <div key={row.item_id} className="grid items-center gap-2 py-2 sm:grid-cols-3">
          <div><Link className="font-medium text-primary underline" to="/finance/payment-plans"
            search={{ order: row.po_id, status: undefined }}>Review {row.po_number}</Link>
            <p>{row.grn_number} · {new Date(row.accepted_at).toLocaleString()}</p></div>
          <div>{row.mpn} · Lot {row.lot_number || "unrecorded"}</div>
          <p>{row.remaining} of {row.accepted_units} units unreserved</p>
        </div>)}</div>}
    {(offset>0 || (query.data?.length ?? 0)>20) && <div className="flex gap-2">
      <Button size="sm" disabled={!offset || query.isFetching} onClick={() => setOffset(offset-20)}>Previous</Button>
      <Button size="sm" disabled={query.isError || query.isFetching || (query.data?.length ?? 0)<=20}
        onClick={() => setOffset(offset+20)}>Next</Button>
    </div>}
  </section>;
}
