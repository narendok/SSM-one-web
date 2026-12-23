import {useQuery} from "@tanstack/react-query";
import {PermissionGate} from "@/components/PermissionGate";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {supabase} from "@/integrations/supabase/client";
import {readRegisterPages} from "@/lib/register-pages";
import {summarizeProjectExpenses, type ProjectExpense} from "@/lib/project-expense-summary";
import {formatMoney} from "@/lib/procurement";
import {Link} from "@tanstack/react-router";

export function ProjectExpenseSummary({projectId, actorId}: {projectId:string; actorId?:string}) {
  return <PermissionGate permission="finance.edit"><ExpenseSummary projectId={projectId} actorId={actorId} /></PermissionGate>;
}
function ExpenseSummary({projectId, actorId}: {projectId:string; actorId?:string}) {
  const query = useQuery({
    queryKey: ["project-expense-summary", actorId, projectId],
    enabled: Boolean(actorId),
    queryFn: async () => {
      const {data} = await readRegisterPages<ProjectExpense>("project expenses", async (from, through) => {
        const {data, count, error} = await supabase.from("quick_expenses")
          .select("id,amount,currency,status", {count:"exact"}).eq("project_id",projectId)
          .order("id").range(from,through);
        return {data: data as ProjectExpense[] | null,count,error};
      });
      return summarizeProjectExpenses(data);
    },
  });
  return <Card className="space-y-2 p-4">
    <h3 className="font-semibold">Recorded project expenses</h3>
    <p className="text-xs text-muted-foreground">Approved and pending requests by currency. Payment and revenue require separate records.</p>
    {query.isPending && <p role="status">Loading expenses…</p>}
    {query.isError && <p role="alert">Expense totals unavailable. <Button variant="link" onClick={() => void query.refetch()}>Retry</Button></p>}
    {query.isSuccess && (query.data.length ? query.data.map(row => <p key={row.currency} className="text-sm">
      {row.currency} · Approved {formatMoney(row.approved,row.currency)} · Pending {formatMoney(row.pending,row.currency)}
    </p>) : <p className="text-sm">No linked expense requests visible.</p>)}
    <Button asChild variant="link"><Link to="/finance/expenses" search={{expense:undefined, project:projectId}}>Open expense register</Link></Button>
  </Card>;
}
