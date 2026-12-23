import { Link } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { Card, CardContent } from "@/components/ui/card";
import { iqcReviewHours } from "@/components/phase6/iqcQueue";
import { useOverdueInspections } from "@/components/phase6/useOverdueInspections";

export function IncomingReviewCard({ actorId }: { actorId: string }) {
  return <PermissionGate permission="quality.view"><Queue actorId={actorId} /></PermissionGate>;
}

function Queue({ actorId }: { actorId: string }) {
  const count = useOverdueInspections(actorId);
  return <Card className={count.data ? "border-destructive/50" : undefined}>
    <CardContent className="p-4">
      <p className="text-sm text-muted-foreground">Overdue incoming inspections</p>
      <p role="status" className="mt-1 text-3xl font-semibold">
        {count.isError ? "Unavailable" : count.isPending ? "…" : count.data}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Pending or held over {iqcReviewHours} hours since creation</p>
      {count.isError && <button className="mr-3 text-xs underline" onClick={() => void count.refetch()}>Retry count</button>}
      <Link className="mt-2 inline-block text-xs font-medium text-primary underline"
        to="/quality/incoming" search={{ grn: undefined, inspection: undefined, queue: "overdue" }}>
        Review overdue inspections
      </Link>
    </CardContent>
  </Card>;
}
