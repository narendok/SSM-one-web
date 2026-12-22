import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readInventoryPages } from "@/lib/assignment-pages";
import { Card } from "@/components/ui/card";

export function ProjectMaterials({ actor, projectId }: { actor: string; projectId: string }) {
  const query = useQuery({
    queryKey: ["assignments_all", actor, "project", projectId],
    queryFn: async () => {
      const rows = await readInventoryPages(async (from, to) => {
        const { data, count, error } = await supabase.from("assignments")
          .select("id,project_id,quantity,quantity_returned", { count: "exact" })
          .eq("project_id", projectId).order("id").range(from, to);
        if (error) throw error;
        return { data, count };
      });
      let issued = 0;
      let returned = 0;
      for (const row of rows) {
        if (row.project_id !== projectId || !Number.isSafeInteger(row.quantity) ||
          !Number.isSafeInteger(row.quantity_returned) || row.quantity < 0 ||
          row.quantity_returned < 0 || row.quantity_returned > row.quantity) {
          throw new Error("Invalid assignment balance");
        }
        issued += row.quantity;
        returned += row.quantity_returned;
      }
      return rows.length ? { Issued: issued, Returned: returned, Outstanding: issued - returned } : null;
    },
  });
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Project material assignments</h2>
      {query.isFetching ? <p role="status">Checking balances…</p>
        : query.isError || !query.isSuccess ? <p role="alert">Balances unavailable.{" "}
          <button className="underline" onClick={() => void query.refetch()}>Retry</button></p>
        : !query.data ? <p>No visible assignments linked to this project.</p>
        : <>
          <dl className="grid gap-3 sm:grid-cols-3">
            {Object.entries(query.data).map(([label, value]) => <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold">{value.toLocaleString()} pcs</dd>
            </div>)}
          </dl>
          <p className="text-xs text-muted-foreground">Visible assignments only. Outstanding parts are still with the team.</p>
        </>}
    </Card>
  );
}
