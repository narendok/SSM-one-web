import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  readSalesProjectStartEligibility,
  readSalesDirectPilotReadiness,
  startSalesResearchProject,
} from "@/lib/sales-project-start.functions";

export function SalesProjectStart({
  actorId,
  baseline,
  requirementNumber,
  departments,
}: {
  actorId: string;
  baseline: { id: string; baseline_number: string; revision_number?: number };
  requirementNumber?: string;
  departments: Array<{ id: string; name: string }>;
}) {
  const read = useServerFn(readSalesProjectStartEligibility);
  const readPilot = useServerFn(readSalesDirectPilotReadiness);
  const start = useServerFn(startSalesResearchProject);
  const client = useQueryClient();
  const [departmentId, setDepartmentId] = useState("");
  const [decision, setDecision] = useState<"RESEARCH_POC" | "DIRECT_PILOT">("RESEARCH_POC");
  const label = decision === "DIRECT_PILOT" ? "Direct Pilot" : "Research/POC";
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const requestKey = useRef<string | null>(null);
  const submitting = useRef(false);
  const eligibility = useQuery({
    queryKey: ["sales-project-start", actorId, baseline.id],
    queryFn: () => read({ data: { baselineId: baseline.id } }),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const pilot = useQuery({
    queryKey: ["sales-direct-pilot", actorId, baseline.id],
    queryFn: () => readPilot({ data: { baselineId: baseline.id } }),
    enabled: eligibility.isSuccess && eligibility.isFetchedAfterMount && eligibility.data === true,
    refetchOnMount: "always",
    retry: false,
  });
  const submission = useMutation({
    mutationFn: (data: {
      baselineId: string;
      departmentId: string;
      decision: "RESEARCH_POC" | "DIRECT_PILOT";
      notes: string;
      requestKey: string;
    }) => start({ data }),
    onSuccess: () => {
      void Promise.all([
        client.invalidateQueries({ queryKey: ["sales_overview"] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]);
    },
    onSettled: () => { submitting.current = false; },
  });

  if (submission.isSuccess) return (
    <div className="space-y-2">
      <p role="status">{label} project started.</p>
      <Button asChild variant="outline">
        <Link to="/projects/$projectId" params={{ projectId: submission.data }} search={{ tab: undefined }}>
          Open project
        </Link>
      </Button>
    </div>
  );
  if (!requestKey.current && eligibility.isError)
    return (
      <p role="alert">
        Project start eligibility could not be verified.{" "}
        <Button type="button" variant="link" onClick={() => void eligibility.refetch()}>
          Retry eligibility check
        </Button>
      </p>
    );
  if (!requestKey.current && (!eligibility.isFetchedAfterMount || !eligibility.data)) return null;

  const pilotReady = pilot.isSuccess && pilot.isFetchedAfterMount && !pilot.isFetching && pilot.data === true;
  const valid =
    confirmed &&
    (requestKey.current !== null || (!eligibility.isFetching && (decision === "RESEARCH_POC" || pilotReady))) &&
    notes.trim().length >= 3 &&
    departments.some(({ id }) => id === departmentId);

  return (
    <form
      className="space-y-3 rounded-md border p-3"
      aria-label={`Start ${label} · ${baseline.baseline_number}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || submitting.current) return;
        submitting.current = true;
        requestKey.current ??= crypto.randomUUID();
        submission.mutate({
          baselineId: baseline.id,
          departmentId,
          decision,
          notes,
          requestKey: requestKey.current,
        });
      }}
    >
      <h3 className="font-medium">{`Start ${label}`}</h3>
      <p className="text-sm">Approved baseline {baseline.baseline_number}</p>
      {requirementNumber && baseline.revision_number && (
        <p className="text-sm">{requirementNumber} · revision {baseline.revision_number}</p>
      )}
      {!requestKey.current && pilot.isError && (
        <p role="alert">
          Direct Pilot readiness could not be verified.{" "}
          <Button type="button" variant="link" onClick={() => void pilot.refetch()}>Retry pilot check</Button>
        </p>
      )}
      {decision === "DIRECT_PILOT" && !requestKey.current && !pilotReady && !pilot.isError && (
        <p role="status">{pilot.isFetching ? "Checking Direct Pilot readiness…" : "Direct Pilot is unavailable. Review the start path."}</p>
      )}
      {(pilotReady || decision === "DIRECT_PILOT") && (
        <label className="grid gap-1 text-sm">
          Start path
          <select
            className="h-9 rounded border bg-background px-2"
            value={decision}
            disabled={Boolean(requestKey.current)}
            onChange={(event) => {
              setDecision(event.target.value === "DIRECT_PILOT" ? "DIRECT_PILOT" : "RESEARCH_POC");
              setConfirmed(false);
            }}
          >
            <option value="RESEARCH_POC">Research/POC</option>
            <option value="DIRECT_PILOT">Direct Pilot</option>
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm">
        Owning department
        <select
          className="h-9 rounded border bg-background px-2"
          value={departmentId}
          disabled={Boolean(requestKey.current)}
          onChange={(event) => { setDepartmentId(event.target.value); setConfirmed(false); }}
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
        {label} decision notes
        <Textarea
          value={notes}
          maxLength={4000}
          disabled={Boolean(requestKey.current)}
          onChange={(event) => { setNotes(event.target.value); setConfirmed(false); }}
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
                setConfirmed(false);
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
