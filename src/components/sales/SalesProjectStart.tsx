import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  readSalesProjectStartEligibility,
  startSalesResearchProject,
} from "@/lib/sales-project-start.functions";

export function SalesProjectStart({
  actorId,
  baseline,
  departments,
}: {
  actorId: string;
  baseline: { id: string; baseline_number: string };
  departments: Array<{ id: string; name: string }>;
}) {
  const read = useServerFn(readSalesProjectStartEligibility);
  const start = useServerFn(startSalesResearchProject);
  const client = useQueryClient();
  const [departmentId, setDepartmentId] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const requestKey = useRef<string | null>(null);
  const eligibility = useQuery({
    queryKey: ["sales-project-start", actorId, baseline.id],
    queryFn: () => read({ data: { baselineId: baseline.id } }),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const submission = useMutation({
    mutationFn: (data: {
      baselineId: string;
      departmentId: string;
      notes: string;
      requestKey: string;
    }) => start({ data }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["sales_overview"] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]);
    },
  });

  if (submission.isSuccess) return <p role="status">Research/POC project started.</p>;
  if (eligibility.isError)
    return <p role="alert">Project start eligibility could not be verified.</p>;
  if (!eligibility.isFetchedAfterMount || !eligibility.data) return null;

  const valid =
    confirmed && notes.trim().length >= 3 && departments.some(({ id }) => id === departmentId);

  return (
    <form
      className="space-y-3 rounded-md border p-3"
      aria-label="Start Research/POC"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || submission.isPending) return;
        requestKey.current ??= crypto.randomUUID();
        submission.mutate({
          baselineId: baseline.id,
          departmentId,
          notes,
          requestKey: requestKey.current,
        });
      }}
    >
      <h3 className="font-medium">Start Research/POC</h3>
      <p className="text-sm">Approved baseline {baseline.baseline_number}</p>
      <label className="grid gap-1 text-sm">
        Owning department
        <select
          className="h-9 rounded border bg-background px-2"
          value={departmentId}
          disabled={Boolean(requestKey.current)}
          onChange={(event) => setDepartmentId(event.target.value)}
        >
          <option value="">Select department</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Research/POC decision notes
        <Textarea
          value={notes}
          maxLength={4000}
          disabled={Boolean(requestKey.current)}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        Start this project from the approved baseline.
      </label>
      <Button type="submit" disabled={!valid || submission.isPending}>
        {submission.isPending ? "Starting…" : submission.isError ? "Retry start" : "Start project"}
      </Button>
      {submission.isError && (
        <div className="space-y-2">
          <p role="alert">{submission.error.message}</p>
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              const refreshed = await eligibility.refetch();
              if (refreshed.data === true && !refreshed.error) {
                requestKey.current = null;
                submission.reset();
              }
            }}
          >
            Refresh eligibility to edit the decision
          </Button>
        </div>
      )}
    </form>
  );
}
