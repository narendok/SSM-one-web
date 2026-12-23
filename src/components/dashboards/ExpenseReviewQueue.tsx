import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const reviewPage = z.array(z.object({
  expense_id: z.string().uuid(),
  expense_number: z.string().trim().min(1),
  next_stage: z.enum(["MANAGER", "FINANCE"]),
})).max(21);

export function ExpenseReviewQueue({ actorId, compact = false }: { actorId: string; compact?: boolean }) {
  return <AssignedReviews key={actorId} actorId={actorId} compact={compact} />;
}

function AssignedReviews({actorId, compact}: {actorId: string; compact: boolean}) {
  const [page, setPage] = useState(0);
  const size = 20;

  const queue = useQuery({
    retry: false,
    refetchInterval: query => query.state.data === null ? false : 60000,
    queryKey: ["my-expense-reviews", actorId, page],
    queryFn: async () => {
      const client = supabase as unknown as {
        rpc(name: "list_my_expense_reviews", args: { p_offset: number }): PromiseLike<{
          data: unknown; error: { code?: string; message: string } | null;
        }>;
      };
      const { data, error } = await client.rpc("list_my_expense_reviews", { p_offset: page * size });
      if (error?.code === "PGRST202") return null;
      if (error) throw error;
      const rows = reviewPage.parse(data);
      if (new Set(rows.map(row => row.expense_id)).size !== rows.length) throw new Error("Duplicate expense review");
      return rows;
    },
  });
  if (queue.isPending) return <p className="text-sm text-muted-foreground">Checking assigned expense reviews…</p>;
  if (queue.isError) return <p role="alert">Assigned expense reviews could not be loaded. <Button variant="link" onClick={() => void queue.refetch()}>Retry</Button></p>;
  if (queue.data === null) return <p role="status" className="text-sm text-muted-foreground">
    Expense review service unavailable. <Button variant="link" onClick={() => void queue.refetch()}>Retry</Button>
  </p>;
  const rows = queue.data;
  const limit = compact ? 3 : size;
  if (!rows.length && !page) return null;
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-medium">My expense reviews</h2>
      {compact && <p className="text-sm text-muted-foreground">
        {rows.length > size ? "20+" : rows.length} assigned across departments · Oldest first
      </p>}
      {!rows.length && <p>No reviews left on this page.</p>}
      <ul className="space-y-1 text-sm">
        {rows.slice(0, limit).map((row) => (
          <li key={row.expense_id}>
            <Link className="underline underline-offset-2" to="/finance/expenses" search={{ expense: row.expense_id }}>
              {row.expense_number}
            </Link>{" "}
            <span className="text-muted-foreground">{row.next_stage === "MANAGER" ? "Manager review" : "Finance review"}</span>
          </li>
        ))}
      </ul>
      {compact && rows.length > limit && <Link className="block text-sm text-primary underline" to="/finance/expenses" search={{}}>View all assigned expense reviews</Link>}
      {!compact && (page > 0 || rows.length > size) && <nav aria-label="Assigned review pages" className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={rows.length <= size} onClick={() => setPage(page + 1)}>Next</Button>
      </nav>}
    </Card>
  );
}
