import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  assignProjectStagePeople,
  readProjectStageAssignmentCandidates,
} from "@/lib/project-stage-work.functions";

export function ProjectStageAssignment({
  projectId,
  recordId,
  actorId,
  updatedAt,
  ownerId,
  reviewerId,
  onSaved,
}: {
  projectId: string;
  recordId: string;
  actorId: string;
  updatedAt: string;
  ownerId: string | null;
  reviewerId: string | null;
  onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState(ownerId ?? "");
  const [reviewer, setReviewer] = useState(reviewerId ?? "");
  const read = useServerFn(readProjectStageAssignmentCandidates);
  const assign = useServerFn(assignProjectStagePeople);
  const candidates = useQuery({
    queryKey: ["project-stage-assignment", actorId, projectId, recordId],
    queryFn: () => read({ data: { projectId, recordId } }),
    enabled: open,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () =>
      assign({
        data: {
          projectId,
          recordId,
          expectedUpdatedAt: updatedAt,
          ownerId: owner,
          reviewerId: reviewer,
        },
      }),
    onSuccess: onSaved,
  });
  if (!open)
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Assign stage team
      </Button>
    );

  const busy = save.isPending || save.isSuccess;
  const valid =
    owner !== reviewer &&
    candidates.data?.some((candidate) => candidate.employee_id === owner && candidate.may_own) &&
    candidates.data?.some(
      (candidate) => candidate.employee_id === reviewer && candidate.may_review,
    );
  const owners = candidates.data?.filter((candidate) => candidate.may_own) ?? [];
  const reviewers = candidates.data?.filter((candidate) => candidate.may_review) ?? [];

  return (
    <form
      className="space-y-2 rounded border p-3"
      aria-label="Assign stage team"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !busy) save.mutate();
      }}
    >
      {candidates.isError && <p role="alert">Eligible project team members could not be loaded.</p>}
      {candidates.isSuccess && (!owners.length || !reviewers.length) && (
        <p className="text-muted-foreground">
          No eligible owner or reviewer is available on the project team.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">
          Stage owner
          <select
            className="h-9 rounded border bg-background px-2"
            disabled={busy || !owners.length}
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          >
            <option value="">Select owner</option>
            {owners.map((candidate) => (
              <option
                key={candidate.employee_id}
                value={candidate.employee_id}
                disabled={candidate.employee_id === reviewer}
              >
                {candidate.employee_name ?? "Name unavailable"}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Stage reviewer
          <select
            className="h-9 rounded border bg-background px-2"
            disabled={busy || !reviewers.length}
            value={reviewer}
            onChange={(event) => setReviewer(event.target.value)}
          >
            <option value="">Select reviewer</option>
            {reviewers.map((candidate) => (
              <option
                key={candidate.employee_id}
                value={candidate.employee_id}
                disabled={candidate.employee_id === owner}
              >
                {candidate.employee_name ?? "Name unavailable"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || busy}>
          {save.isPending ? "Saving…" : "Save stage team"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
