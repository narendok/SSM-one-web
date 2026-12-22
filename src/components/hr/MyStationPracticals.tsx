import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

type Review = {
  employee_id: string; employee_name: string | null; employee_code: string | null;
  station_id: string; station_code: string; reviewer: "L1" | "QA";
  practical_id: string | null; evidence_ref: string | null;
};
type Reply<T> = { data: T | null; error: { code: string } | null };
const client = supabase as unknown as {
  rpc(name: "my_station_practicals"): { range(start: number, end: number): PromiseLike<Reply<Review[]>> };
  rpc(name: "sign_station_practical", args: {
    p_employee: string; p_station: string; p_evidence: string; p_role: string;
  }): PromiseLike<Reply<string>>;
};

async function readQueue() {
  const rows: Review[] = [];
  for (;;) {
    const { data, error } = await client.rpc("my_station_practicals").range(rows.length, rows.length + 99);
    if (!rows.length && error?.code === "PGRST202") return [];
    if (error || !data) throw new Error("Cannot load station reviews.");
    rows.push(...data);
    if (data.length < 100) return rows;
  }
}

export function MyStationPracticals({ actorId }: { actorId: string }) {
  const queue = useQuery({ queryKey: ["station-practicals", actorId], queryFn: readQueue, retry: false });
  const [selection, setSelection] = useState("");
  const reviews = queue.data ?? [];
  const keyOf = (r: Review) => JSON.stringify([r.employee_id, r.station_id, r.practical_id, r.reviewer]);
  const current = reviews.find(r => keyOf(r) === selection);
  const sign = useMutation({
    mutationFn: async ({ row, evidence }: { row: Review; evidence: string }) => {
      const { data, error } = await client.rpc("sign_station_practical", {
        p_employee: row.employee_id, p_station: row.station_id, p_role: row.reviewer, p_evidence: evidence,
      });
      if (error || !data || (row.reviewer === "QA" && data !== row.practical_id)) throw new Error();
    },
    onSuccess: async () => {
      setSelection("");
      toast.success("Practical sign-off recorded");
      await queue.refetch();
    },
    onError: () => toast.error("Sign-off unconfirmed. Check your assignment and evidence before retrying."),
  });
  if (queue.isError) return <Button variant="outline" onClick={() => queue.refetch()}>Retry station reviews</Button>;
  if (!reviews.length) return null;
  return <Card>
    <CardHeader><CardTitle>Station practicals ({reviews.length})</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <select className="w-full rounded-md border bg-background p-2 text-sm" aria-label="Station assessment"
        value={current ? selection : ""} disabled={sign.isPending} onChange={event => setSelection(event.target.value)}>
        <option value="">Select employee and station</option>
        {reviews.map(row => <option key={keyOf(row)} value={keyOf(row)}>
          {row.reviewer} · {row.station_code} · {row.employee_name} ({row.employee_code || row.employee_id}) {row.evidence_ref}
        </option>)}
      </select>
      {current && <form key={selection} className="space-y-3" onSubmit={event => {
        event.preventDefault();
        const evidence = current.evidence_ref ?? String(new FormData(event.currentTarget).get("evidence") ?? "").trim();
        if (evidence && !sign.isPending) sign.mutate({ row: current, evidence });
      }}>
        {current.reviewer === "QA" ? <p className="break-words">L1 evidence · {current.evidence_ref}</p> :
          <Input name="evidence" required pattern=".*\S.*" maxLength={200} aria-label="Evidence reference" placeholder="Practical assessment evidence reference" />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" required />
          I verified this employee’s practical assessment for {current.station_code}.
        </label>
        <Button disabled={sign.isPending || queue.isFetching}>Sign as {current.reviewer}</Button>
      </form>}
    </CardContent>
  </Card>;
}
