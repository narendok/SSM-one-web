import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { advanceProjectStageWork } from "@/lib/project-stage-work.functions";

export function ProjectStageWorkActions({
  projectId,
  recordId,
  status,
  updatedAt,
  readyToStart,
  hasReviewer,
  onSaved,
}: {
  projectId: string;
  recordId: string;
  status: string;
  updatedAt: string;
  readyToStart: boolean;
  hasReviewer: boolean;
  onSaved: () => Promise<void>;
}) {
  const advance = useServerFn(advanceProjectStageWork);
  const [note, setNote] = useState("");
  const action = status === "NOT_STARTED" ? "START" : "SUBMIT_REVIEW";
  const movement = useMutation({
    mutationFn: () =>
      advance({
        data: {
          projectId,
          recordId,
          action,
          expectedUpdatedAt: updatedAt,
          note: action === "SUBMIT_REVIEW" ? note.trim() : null,
        },
      }),
    onSuccess: onSaved,
  });

  if (!["NOT_STARTED", "IN_PROGRESS"].includes(status)) return null;
  if (action === "START" && !readyToStart)
    return (
      <p className="text-muted-foreground">
        Predecessor completion must be verified before starting.
      </p>
    );
  if (action === "SUBMIT_REVIEW" && !hasReviewer)
    return <p className="text-muted-foreground">Assign a reviewer before submitting this stage.</p>;

  return (
    <div className="space-y-2">
      {action === "SUBMIT_REVIEW" && (
        <label className="grid gap-1">
          Review note
          <Textarea
            value={note}
            maxLength={4000}
            disabled={movement.isPending}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={
          movement.isPending ||
          movement.isSuccess ||
          (action === "SUBMIT_REVIEW" && note.trim().length < 3)
        }
        onClick={() => movement.mutate()}
      >
        {movement.isPending
          ? "Saving…"
          : action === "START"
            ? "Start stage"
            : "Submit stage for review"}
      </Button>
      {movement.isError && <p role="alert">{movement.error.message}</p>}
    </div>
  );
}
