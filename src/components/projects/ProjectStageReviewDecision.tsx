import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { reviewProjectStageWork } from "@/lib/project-stage-work.functions";

export function ProjectStageReviewDecision({
  actorId,
  projectId,
  recordId,
  updatedAt,
  gated,
  onSaved,
}: {
  actorId: string;
  projectId: string;
  recordId: string;
  updatedAt: string;
  gated: boolean;
  onSaved: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [evidenceId, setEvidenceId] = useState("");
  const save = useServerFn(reviewProjectStageWork);
  const files = useQuery({
    queryKey: ["stage-review-evidence", actorId, projectId],
    enabled: !gated,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("drive_nodes")
        .select("id,name,current_version")
        .eq("project_id", projectId)
        .eq("node_type", "FILE")
        .eq("is_trashed", false)
        .not("storage_path", "is", null)
        .gt("current_version", 0)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const selected = files.data?.find((file) => file.id === evidenceId);
  const decision = useMutation({
    mutationFn: (action: "COMPLETE" | "REQUEST_REWORK") =>
      save({
        data: {
          projectId,
          recordId,
          expectedUpdatedAt: updatedAt,
          decision: action,
          note,
          evidenceId: action === "COMPLETE" ? (selected?.id ?? null) : null,
          evidenceVersion: action === "COMPLETE" ? (selected?.current_version ?? null) : null,
        },
      }),
    onSuccess: onSaved,
  });
  const busy = decision.isPending || decision.isSuccess;

  return (
    <div className="space-y-2 rounded border p-3">
      <p className="font-medium">Assigned stage review</p>
      <label className="grid gap-1">
        Reviewer decision note
        <Textarea
          value={note}
          maxLength={4000}
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {gated ? (
        <p className="text-muted-foreground">Completion requires a governed handover.</p>
      ) : (
        <label className="grid gap-1">
          Project evidence revision
          <select
            className="h-9 rounded border bg-background px-2"
            value={evidenceId}
            disabled={busy || !files.data}
            onChange={(event) => setEvidenceId(event.target.value)}
          >
            <option value="">Select evidence</option>
            {files.data?.map((file) => (
              <option key={file.id} value={file.id}>
                {file.name} · revision {file.current_version}
              </option>
            ))}
          </select>
        </label>
      )}
      {files.isError && <p role="alert">Project evidence could not be loaded.</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || note.trim().length < 3}
          onClick={() => decision.mutate("REQUEST_REWORK")}
        >
          Request rework
        </Button>
        {!gated && (
          <Button
            type="button"
            size="sm"
            disabled={busy || note.trim().length < 3 || !selected}
            onClick={() => decision.mutate("COMPLETE")}
          >
            Complete with evidence
          </Button>
        )}
      </div>
      {decision.isError && <p role="alert">{decision.error.message}</p>}
    </div>
  );
}
