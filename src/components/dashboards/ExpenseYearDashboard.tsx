import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { PermissionGate } from "@/components/PermissionGate";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/procurement";
import { financialYearRange } from "@/lib/financial-year";

export function ExpenseYearDashboard({actorId}: {actorId:string}) {
  return <PermissionGate permission="finance.edit">
    <YearSummary key={actorId} actorId={actorId} />
  </PermissionGate>;
}

function YearSummary({actorId}: {actorId:string}) {
  const [month, setMonth] = useState(4);
  const [offset, setOffset] = useState(0);
  const range = financialYearRange(month,offset);
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="font-semibold">Financial year expenses</h2>
      <label className="text-sm">Start month{" "}
        <select className="rounded border bg-background p-2" value={month} onChange={e => setMonth(Number(e.target.value))}>
          {Array.from({length:12}, (_,i) => <option key={i} value={i+1}>{new Date(2024,i,1).toLocaleString("en",{month:"long"})}</option>)}
        </select>
      </label>
      {[0,-1].map(value => <Button key={value} variant="outline" aria-pressed={offset===value}
        onClick={()=>setOffset(value)}>{value===0 ? "Current financial year" : "Previous financial year"}</Button>)}
      <Link className="text-sm text-primary underline" to="/finance/expenses"
        search={{ fiscalMonth:month, yearOffset:offset }}>View requests created in this period</Link>
    </div>
    <ExpensePeriodTotals actorId={actorId} {...range} />
  </section>;
}

export function ExpensePeriodTotals({ actorId, from, through }: { actorId: string; from: string; through: string }) {
  type Totals = {
    currency: string; approved_count: number; approved_amount: number;
    settled_count: number; settled_amount: number;
  };
  const period = useQuery({
    queryKey: ["finance-expense-period-totals", actorId, from, through],
    queryFn: async () => {
      const client = supabase as unknown as {
        rpc(name: "get_finance_expense_period_totals", args: { p_from: string; p_through: string }): PromiseLike<{
          data: Totals[] | null; error: { message: string } | null;
        }>;
      };
      const { data, error } = await client.rpc("get_finance_expense_period_totals", { p_from: from, p_through: through });
      if (error) throw error;
      if (!Array.isArray(data) || new Set(data.map(row => row.currency)).size !== data.length ||
          data.some(row => !/^[A-Z]{3}$/.test(row.currency) ||
            [row.approved_amount,row.settled_amount].some(value => !/^\d+(\.\d+)?$/.test(String(value)) || !Number.isFinite(Number(value))) ||
            [row.approved_count,row.settled_count].some(value => !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)))))
        throw new Error("Incomplete expense totals");
      return data;
    },
  });
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-medium">Expense totals · {from} – {through}</h2>
      <p className="text-sm text-muted-foreground">
        Approvals use Finance review date (UTC). Settlements use recorded payment date. Totals are independent of page and register filters.
      </p>
      {period.isPending && <p>Loading expense totals…</p>}
      {period.isError && <p role="alert">Expense totals could not be loaded. <Button variant="link" onClick={() => void period.refetch()}>Retry</Button></p>}
      {period.isSuccess && !period.data.length && <p className="text-sm">No approvals or settlements in this period.</p>}
      {period.isSuccess && !!period.data.length && <Table>
        <TableHeader><TableRow><TableHead>Currency</TableHead><TableHead>Approved during period</TableHead><TableHead>Paid during period</TableHead></TableRow></TableHeader>
        <TableBody>
          {period.data.map((row) => <TableRow key={row.currency}>
            <TableCell>{row.currency}</TableCell>
            <TableCell>{formatMoney(row.approved_amount, row.currency)} ({row.approved_count})</TableCell>
            <TableCell>{formatMoney(row.settled_amount, row.currency)} ({row.settled_count})</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
    </Card>
  );
}
