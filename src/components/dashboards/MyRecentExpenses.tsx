import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const decision = z.enum(["APPROVED","REJECTED"]).nullable();
const recent = z.array(z.object({
  expense_id: z.string().uuid(),
  expense_number: z.string().trim().min(1),
  request_status: z.string().trim().min(1),
  manager_decision: decision,
  finance_decision: decision,
  settled_on: z.string().date().nullable(),
})).max(3);

export function expenseProgress(row: z.infer<typeof recent>[number]) {
  const status = row.request_status.toUpperCase();
  const manager = row.manager_decision;
  const finance = row.finance_decision;
  if (row.settled_on || finance === "APPROVED") {
    if (manager !== "APPROVED" || finance !== "APPROVED" || status !== "APPROVED")
      return "Check approval and settlement evidence";
    return row.settled_on ? "Payment recorded · " + row.settled_on : "Finance approved · No payment recorded";
  }
  if (status === "REJECTED") {
    if (manager === "REJECTED" && !finance) return "Rejected by manager";
    if (manager === "APPROVED" && finance === "REJECTED") return "Rejected by Finance";
  }
  if (status === "SUBMITTED" && !finance && manager === "APPROVED") return "Manager approved · Awaiting Finance";
  if (status === "SUBMITTED" && !manager && !finance) return "Submitted · Manager review pending";
  return status.replaceAll("_", " ") + " · Check details";
}

export function MyRecentExpenses({actorId}: {actorId: string}) {
  const query = useQuery({
    queryKey: ["quick_expenses", actorId, "recent-personal"],
    retry: false,
    refetchInterval: q => q.state.data === null ? false : 60000,
    queryFn: async () => {
      const client = supabase as unknown as {
        rpc(name: "my_recent_expenses"): PromiseLike<{data: unknown; error: {code?:string} | null}>;
      };
      const {data,error} = await client.rpc("my_recent_expenses");
      if (error?.code === "PGRST202") return null;
      if (error) throw error;
      return recent.parse(data);
    },
  });
  return <Card className="space-y-2 p-4">
    <div className="flex flex-wrap justify-between gap-2">
      <h2 className="font-medium">My recent expenses</h2>
      <Link className="text-sm text-primary underline" to="/finance/expenses" search={{mine:true}}>View my requests</Link>
    </div>
    {query.isPending ? <p role="status">Loading requests…</p>
      : query.isError || !query.data ? <p role="status">Expense summary unavailable. <Button variant="link" onClick={()=>void query.refetch()}>Retry summary</Button></p>
      : !query.data.length ? <p className="text-sm">No requests found.</p>
      : <ul className="divide-y">{query.data.map(row=><li key={row.expense_id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
          <Link className="text-primary underline" to="/finance/expenses" search={{expense:row.expense_id,mine:true}}>{row.expense_number}</Link>
          <span>{expenseProgress(row)}</span>
        </li>)}</ul>}
  </Card>;
}
