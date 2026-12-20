import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createProjectStageDraft } from "@/lib/project-stage-draft.functions";
import { supabase } from "@/integrations/supabase/client";

export function ProjectStageDraft({
  projectId,
  departmentId,
  actorId,
}: {
  projectId: string;
  departmentId: string;
  actorId: string;
}) {
  const [templateId, setTemplateId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const key = useRef<string | null>(null);
  const create = useServerFn(createProjectStageDraft);
  const client = useQueryClient();
  const candidates = useQuery({
    queryKey: ["project-stage-template-options", actorId, projectId, departmentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("department_process_templates")
        .select("id,title,version")
        .eq("department_id", departmentId)
        .eq("status", "ACTIVE")
        .order("title");
      if (error) throw error;
      return data ?? [];
    },
    refetchOnMount: "always",
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (requestKey: string) => create({ data: { projectId, templateId, requestKey } }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["recorded-lifecycle-stages", actorId, projectId] }),
        client.invalidateQueries({ queryKey: ["shared_product_lifecycle", projectId] }),
        client.invalidateQueries({ queryKey: ["project_tasks", projectId] }),
      ]);
    },
  });

  if (candidates.isError) return <p role="alert">Active process templates could not be loaded.</p>;
  if (!candidates.isFetchedAfterMount) return null;
  if (!candidates.data?.length)
    return (
      <p className="text-sm text-muted-foreground">
        No active process template is visible for the owning department.
      </p>
    );
  const valid = confirmed && candidates.data.some((candidate) => candidate.id === templateId);

  return (
    <form
      className="mt-3 space-y-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || mutation.isPending || mutation.isSuccess) return;
        key.current ??= crypto.randomUUID();
        mutation.mutate(key.current);
      }}
    >
      <label className="grid gap-1 text-sm">
        Active process template
        <select
          className="h-9 rounded border bg-background px-2"
          value={templateId}
          disabled={Boolean(key.current)}
          onChange={(event) => {
            setTemplateId(event.target.value);
            setConfirmed(false);
          }}
        >
          <option value="">Select template revision</option>
          {candidates.data.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.title} · revision {candidate.version}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        Create draft stages and tasks from this template revision.
      </label>
      <Button type="submit" size="sm" disabled={!valid || mutation.isPending || mutation.isSuccess}>
        {mutation.isPending
          ? "Creating…"
          : mutation.isError
            ? "Retry draft creation"
            : "Create lifecycle draft"}
      </Button>
      {mutation.isError && (
        <div className="space-y-2">
          <p role="alert" className="text-sm">
            {mutation.error.message}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await client.invalidateQueries({
                queryKey: ["recorded-lifecycle-stages", actorId, projectId],
              });
              key.current = null;
              mutation.reset();
            }}
          >
            Refresh stage records before editing
          </Button>
        </div>
      )}
    </form>
  );
}
