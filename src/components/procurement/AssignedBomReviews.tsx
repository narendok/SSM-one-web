import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { procurementReviewContractState } from "@/lib/project-bom-procurement-review";
import { listAssignedProjectBomReviews, readProjectBomProcurementReview } from "@/lib/project-bom-procurement-review.functions";
import { ProcurementReviewQueue } from "./ProcurementReviewQueue";

export function AssignedBomReviews() {
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState("");
  const list = useServerFn(listAssignedProjectBomReviews);
  const read = useServerFn(readProjectBomProcurementReview);
  const enabled = Boolean(user && procurementReviewContractState.deployed);
  const queue = useQuery({
    queryKey: ["assigned-bom-reviews", user?.id],
    enabled,
    queryFn: () => list(),
    retry: false,
  });
  const selected = queue.data?.find((row) => row.request_id === selectedId);
  const review = useQuery({
    queryKey: ["assigned-bom-review", user?.id, selected?.request_id],
    enabled: enabled && queue.isSuccess && Boolean(selected),
    queryFn: () => read({ data: { requestId: selected!.request_id } }),
    retry: false,
  });

  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Assigned BOM reviews</h2>
      {!enabled ? <p className="text-sm text-muted-foreground">{procurementReviewContractState.submitDisabledReason}</p>
        : queue.isError ? <p role="alert">Assigned reviews could not be loaded.{" "}
          <Button variant="link" onClick={() => void queue.refetch()}>Retry</Button>
        </p>
        : queue.isPending ? <p role="status">Loading assigned reviews…</p>
        : queue.data.length === 0 ? <p>No BOM reviews are assigned to your projects.</p>
        : (
          <label className="block text-sm">
            BOM review
            <select className="mt-1 block w-full rounded border bg-background p-2"
              value={selected?.request_id ?? ""} onChange={(event) => setSelectedId(event.target.value)}>
              <option value="">Select a review</option>
              {queue.data.map((row) => (
                <option key={row.request_id} value={row.request_id}>
                  {row.bom_number} · Rev {row.bom_revision ?? "TBC"} · {row.status.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
        )}
      {enabled && queue.isSuccess && selected && (
        review.isError ? <p role="alert">This review could not be loaded.{" "}
          <Button variant="link" onClick={() => void review.refetch()}>Retry review</Button>
        </p> : review.isSuccess ? <ProcurementReviewQueue key={selected.request_id} review={review.data} onUpdated={() => review.refetch()} />
          : <p role="status">Loading selected review…</p>
      )}
    </Card>
  );
}
