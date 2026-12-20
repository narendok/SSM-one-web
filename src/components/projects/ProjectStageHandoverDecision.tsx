import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decideProjectStageHandover } from "@/lib/project-stage-work.functions";

export function ProjectStageHandoverDecision({
  projectId,
  recordId,
  evidenceVersion,
  evidenceName,
  requestNote,
  mayAccept,
  onSaved,
}: {
  projectId: string;
  recordId: string;
  evidenceVersion: number;
  evidenceName: string | null;
  requestNote: string;
  mayAccept: boolean;
  onSaved: () => Promise<void>;
}) {
  const save = useServerFn(decideProjectStageHandover);
  const [note, setNote] = useState("");
  const decision = useMutation({
    mutationFn: (accept: boolean) => save({ data: { projectId, recordId, note, accept } }),
    onSuccess: onSaved,
  });
  const disabled = decision.isPending || decision.isSuccess || note.trim().length < 3;
  return (
    <div className="space-y-2 rounded border p-3">
      <p className="font-medium">
        Handover awaiting approval · evidence revision {evidenceVersion}
      </p>
      <p>{evidenceName ?? "Evidence revision unavailable"}</p>
      <p className="whitespace-pre-wrap">{requestNote}</p>
      {mayAccept && (
        <>
          <label className="grid gap-1">
            Handover decision note
            <Textarea
              value={note}
              maxLength={4000}
              onChange={(event) => setNote(event.target.value)}
              disabled={decision.isPending}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              type="button"
              disabled={disabled || !evidenceName}
              onClick={() => decision.mutate(true)}
            >
              Accept handover
            </Button>
            <Button
              size="sm"
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => decision.mutate(false)}
            >
              Return for rework
            </Button>
          </div>
          {decision.isError && <p role="alert">{decision.error.message}</p>}
        </>
      )}
    </div>
  );
}
