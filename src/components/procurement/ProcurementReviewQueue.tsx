import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ClipboardCheck, LockKeyhole } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { analysisLabel, procurementAnalysisPayload, procurementReviewContractState, reviewDecisionLabel, type ProcurementAnalysisDraft, type ProcurementAnalysisState } from "@/lib/project-bom-procurement-review";
import { analyzeProjectBomProcurementReview, decideProjectBomProcurementReview, type ProcurementReviewRequest } from "@/lib/project-bom-procurement-review.functions";

export type ProcurementReviewQueueRow = {
  request: string;
  project: string;
  bomRevision: string;
  submitted: string;
  availability: ProcurementAnalysisState;
  cost: ProcurementAnalysisState;
  sourcing: ProcurementAnalysisState;
};

const analysisStates: ProcurementAnalysisState[] = ["PENDING", "AVAILABLE", "UNAVAILABLE", "TBC"];
const emptyDraft: ProcurementAnalysisDraft = { availabilityState: "PENDING", costState: "PENDING", sourcingState: "PENDING", observedUnitCost: "", currency: "", supplierName: "", leadTimeDays: "", alternateComponentId: "", analysisNote: "" };

function analysisVariant(state: ProcurementAnalysisState) {
  if (state === "AVAILABLE") return "secondary" as const;
  if (state === "UNAVAILABLE") return "destructive" as const;
  return "outline" as const;
}

function AnalysisStateSelect({ label, value, onChange, disabled }: { label: string; value: ProcurementAnalysisState; onChange: (value: ProcurementAnalysisState) => void; disabled: boolean }) {
  return <label className="grid gap-1 text-sm"><span>{label}</span><Select value={value} onValueChange={(next) => onChange(next as ProcurementAnalysisState)} disabled={disabled}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{analysisStates.map((state) => <SelectItem key={state} value={state}>{analysisLabel(state)}</SelectItem>)}</SelectContent></Select></label>;
}

export function ProcurementReviewQueue({ rows = [], review, readOnly = false, onUpdated }: { rows?: ProcurementReviewQueueRow[]; review?: ProcurementReviewRequest; readOnly?: boolean; onUpdated?: () => Promise<unknown> }) {
  const [drafts, setDrafts] = useState<Record<string, ProcurementAnalysisDraft>>({});
  const [decisionNote, setDecisionNote] = useState("");
  const analyze = useServerFn(analyzeProjectBomProcurementReview);
  const analysis = useMutation({
    mutationFn: (data: NonNullable<Parameters<typeof analyze>[0]>["data"]) => analyze({ data }),
    onSuccess: async (_, data) => {
      await onUpdated?.();
      setDrafts((current) => {
        const next = { ...current };
        delete next[data.requestLineId];
        return next;
      });
    },
  });
  const disabled = !procurementReviewContractState.deployed || readOnly || analysis.isPending ||
    review?.status !== "PENDING_PROCUREMENT_ANALYSIS";
  const retryAnalysis = analysis.isError ? analysis.variables : undefined;
  const decide = useServerFn(decideProjectBomProcurementReview);
  const decision = useMutation({
    mutationFn: (data: NonNullable<Parameters<typeof decide>[0]>["data"]) => decide({ data }),
    onSuccess: async () => { await onUpdated?.(); },
  });
  const retryDecision = decision.isError ? decision.variables : undefined;
  const recordedAnalyses = review?.lines.flatMap((line) => line.analysis
    ? [{ requestLineId: line.id, analysisRevision: line.analysis.revision }]
    : []) ?? [];
  const canDecide = !disabled && !retryAnalysis && !decision.isPending && !decision.isSuccess &&
    Boolean(review?.pinnedBomRevision) && decisionNote.trim().length > 0 && decisionNote.trim().length <= 500;

  function recordDecision(choice: "ALLOW" | "DENY") {
    if (!canDecide || !review?.pinnedBomRevision) return;
    if (retryDecision) {
      decision.mutate(retryDecision);
      return;
    }
    if (choice === "ALLOW" && recordedAnalyses.length !== review.lines.length) return;
    decision.mutate({
      requestId: review.id,
      expectedBomRevision: review.pinnedBomRevision,
      expectedBomUpdatedAt: review.pinnedBomUpdatedAt,
      reviewedAnalysisRevisions: choice === "ALLOW" ? recordedAnalyses : [],
      decision: choice,
      decisionNote: decisionNote.trim(),
      requestKey: crypto.randomUUID(),
    });
  }

  const updateDraft = (lineId: string, patch: Partial<ProcurementAnalysisDraft>) => setDrafts((current) => ({ ...current, [lineId]: { ...(current[lineId] ?? emptyDraft), ...patch } }));
  return <Card className="p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-semibold">{readOnly ? "Submitted Procurement review" : "Procurement review queue"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{readOnly ? "Saved lines and recorded Procurement findings for this BOM revision." : "Review requests tied to saved BOM revisions."}</p>
      </div>
      <LockKeyhole className="size-5 text-muted-foreground" aria-hidden="true" />
    </div>

    {!procurementReviewContractState.deployed && <div role="status" className="mt-4 flex gap-2 border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-muted-foreground"><ClipboardCheck className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /><span>{procurementReviewContractState.submitDisabledReason}</span></div>}

    {review ? <div className="mt-4 space-y-4"><div className="grid gap-3 border p-3 text-sm sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Immutable request</p><p className="mt-1 font-mono text-xs">{review.id}</p></div><div><p className="text-xs text-muted-foreground">Pinned BOM</p><p className="mt-1 font-medium">{review.pinnedBomNumber} · revision {review.pinnedBomRevision ?? "TBC"}</p></div><div><p className="text-xs text-muted-foreground">Status</p><p className="mt-1 font-medium">{review.status.replaceAll("_", " ")}</p></div></div>{review.lines.map((line) => { const draft = drafts[line.id] ?? emptyDraft; const payload = procurementAnalysisPayload(draft); return <section className="border p-3" key={line.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">Line {line.lineNumber} · {line.mpn}</p><p className="mt-1 text-sm text-muted-foreground">{line.description} · {line.referenceDesignators} · qty {line.quantity}</p><p className="mt-1 text-xs text-muted-foreground">{line.sourceKind === "EXISTING_COMPONENT" ? `Pinned catalog component${line.sourceBomItemId ? " from saved BOM item" : ""}` : "New-part proposal — no component has been created"}</p></div>{line.analysis && <div className="flex gap-2"><Badge variant={analysisVariant(line.analysis.availabilityState)}>{analysisLabel(line.analysis.availabilityState)}</Badge><Badge variant={analysisVariant(line.analysis.costState)}>{analysisLabel(line.analysis.costState)}</Badge><Badge variant={analysisVariant(line.analysis.sourcingState)}>{analysisLabel(line.analysis.sourcingState)}</Badge></div>}</div>{readOnly && line.analysis && <div className="mt-3 space-y-2 text-sm">
      <dl className="grid gap-2 sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Observed unit cost</dt><dd>
          {line.analysis.observedUnitCost === null ? "TBC" :
            [line.analysis.currency, line.analysis.observedUnitCost].filter((value) => value !== null).join(" ")}
        </dd></div>
        <div><dt className="text-muted-foreground">Supplier / source</dt><dd>{line.analysis.supplierName || "TBC"}</dd></div>
        <div><dt className="text-muted-foreground">Lead time</dt><dd>
          {line.analysis.leadTimeDays === null ? "TBC" : line.analysis.leadTimeDays + " days"}
        </dd></div>
        <div><dt className="text-muted-foreground">Analysis revision</dt><dd>{line.analysis.revision}</dd></div>
      </dl>
      <p className="whitespace-pre-wrap break-words">{line.analysis.analysisNote}</p>
    </div>}{!readOnly && <><div className="mt-4 grid gap-3 md:grid-cols-3"><AnalysisStateSelect label="Availability" value={draft.availabilityState} onChange={(availabilityState) => updateDraft(line.id, { availabilityState })} disabled={disabled} /><AnalysisStateSelect label="Cost" value={draft.costState} onChange={(costState) => updateDraft(line.id, { costState })} disabled={disabled} /><AnalysisStateSelect label="Sourcing" value={draft.sourcingState} onChange={(sourcingState) => updateDraft(line.id, { sourcingState })} disabled={disabled} /><label className="grid gap-1 text-sm">Observed unit cost<Input inputMode="decimal" value={draft.observedUnitCost} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { observedUnitCost: event.target.value })} placeholder="TBC" /></label><label className="grid gap-1 text-sm">Currency<Input value={draft.currency} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { currency: event.target.value })} placeholder="TBC" /></label><label className="grid gap-1 text-sm">Lead time (days)<Input inputMode="numeric" value={draft.leadTimeDays} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { leadTimeDays: event.target.value })} placeholder="TBC" /></label><label className="grid gap-1 text-sm md:col-span-2">Supplier / source<Input value={draft.supplierName} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { supplierName: event.target.value })} placeholder="TBC" /></label><label className="grid gap-1 text-sm">Alternate component ID<Input value={draft.alternateComponentId} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { alternateComponentId: event.target.value })} placeholder="Optional exact catalog ID" /></label></div><label className="mt-3 grid gap-1 text-sm">Analysis note<Textarea value={draft.analysisNote} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => updateDraft(line.id, { analysisNote: event.target.value })} placeholder="Current source, constraint, or follow-up" /></label><div className="mt-3 flex flex-wrap items-center gap-3"><Button type="button" size="sm" disabled={disabled || Boolean(retryDecision) || decision.isPending || decision.isSuccess || (!payload && retryAnalysis?.requestLineId !== line.id) || Boolean(retryAnalysis && retryAnalysis.requestLineId !== line.id)}
      onClick={() => {
        if (retryAnalysis?.requestLineId === line.id) {
          analysis.mutate(retryAnalysis);
        } else if (payload) {
          analysis.mutate({ requestId: review.id, requestLineId: line.id,
            expectedAnalysisRevision: line.analysis?.revision ?? 0,
            analysis: payload, requestKey: crypto.randomUUID() });
        }
      }}>{retryAnalysis?.requestLineId === line.id ? "Retry same analysis" : "Record analysis"}</Button>
      {retryAnalysis?.requestLineId === line.id && <p role="alert">{analysis.error?.message}</p>}<span className="text-xs text-muted-foreground">{payload ? "Draft is structurally ready; protected validation remains server-owned." : "Add a valid note and non-negative numeric values where supplied."}</span></div></>}</section>; })}{!readOnly && <section className="border p-3"><label className="grid gap-1 text-sm">Decision rationale<Textarea value={decisionNote} disabled={disabled || Boolean(retryAnalysis) || Boolean(retryDecision) || decision.isPending || decision.isSuccess} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Required by the protected decision contract" /></label><div className="mt-3 flex flex-wrap gap-2">{retryDecision ? (
      <Button type="button" disabled={!canDecide} onClick={() => recordDecision(retryDecision.decision)}>
        Retry same decision
      </Button>
    ) : (
      <>
        <Button type="button" disabled={!canDecide || recordedAnalyses.length !== review.lines.length}
          onClick={() => recordDecision("ALLOW")}>{reviewDecisionLabel("ALLOW_FOR_HARDWARE_SELECTION")}</Button>
        <Button type="button" variant="destructive" disabled={!canDecide}
          onClick={() => recordDecision("DENY")}>{reviewDecisionLabel("DENY")}</Button>
      </>
    )}
    {decision.isError && <p role="alert">{decision.error.message}</p>}
    {decision.isSuccess && <p role="status">Procurement decision recorded.</p>}<span className="self-center text-xs text-muted-foreground">An allow only hands off for Hardware selection; it does not release the BOM, approve a part, order material, or change stock.</span></div></section>}</div> : rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No review requests are loaded. The unaccepted contract is not queried and no queue, analysis, decision, order, stock, or release record is created.</p> : <div className="mt-4 overflow-x-auto border"><table className="w-full text-left text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Request</th><th className="px-3 py-2 font-medium">Project / BOM pin</th><th className="px-3 py-2 font-medium">Availability</th><th className="px-3 py-2 font-medium">Cost</th><th className="px-3 py-2 font-medium">Sourcing</th><th className="px-3 py-2 font-medium">Action</th></tr></thead><tbody>{rows.map((row) => <tr key={row.request} className="border-t"><td className="px-3 py-3 font-mono text-xs">{row.request}<span className="mt-1 block font-sans text-muted-foreground">{row.submitted}</span></td><td className="px-3 py-3"><span className="block font-medium">{row.project}</span><span className="text-xs text-muted-foreground">{row.bomRevision}</span></td><td className="px-3 py-3"><Badge variant={analysisVariant(row.availability)}>{analysisLabel(row.availability)}</Badge></td><td className="px-3 py-3"><Badge variant={analysisVariant(row.cost)}>{analysisLabel(row.cost)}</Badge></td><td className="px-3 py-3"><Badge variant={analysisVariant(row.sourcing)}>{analysisLabel(row.sourcing)}</Badge></td><td className="px-3 py-3"><Button type="button" size="sm" variant="outline" disabled title="Requires the separately accepted protected Procurement contract">{reviewDecisionLabel("ALLOW_FOR_HARDWARE_SELECTION")}</Button></td></tr>)}</tbody></table></div>}
  </Card>;
}