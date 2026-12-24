import { ClientSpecReview } from "@/components/sales/ClientSpecReview";
import {PrivateDraft,draftSnapshot} from "@/components/sales/PrivateDraft";
import type { IntakePolicy } from "@/lib/intake-policy";
import { ParameterLabel } from "@/components/sales/EnquiryRequirements";
import { reviewedSummary, readEnquiryGuidedParameters } from "@/lib/guided-requirement-bridge";
import { GuidedRequirementWizardDialog } from "@/components/sales/GuidedRequirementWizardDialog";
import { ClientBaselineReviews } from "@/components/sales/ClientBaselineReviews";
import { useAuth } from "@/hooks/useAuth";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, FileLock2, FileText, Send, ShieldAlert, ShieldCheck, UploadCloud } from "lucide-react";
import { acceptExternalInvitation, getExternalPortal, respondToExternalReview } from "@/lib/external-portal.functions";
import { submitClientRequirement } from "@/lib/client-requirement-intake.functions";
import { clientRequirementIntakeSchema, clientRequirementRequestKey, protectedIntakeAvailability } from "@/lib/client-requirement-intake";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

export const Route = createFileRoute("/external-portal/$token")({
  head: () => ({ meta: [{ title: "External portal — SSM One" }, { name: "description", content: "Secure external collaboration workspace." }, { property: "og:title", content: "External portal — SSM One" }, { property: "og:description", content: "Secure external collaboration workspace." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ExternalPortalInvitation,
});

function ExternalPortalInvitation() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const accept = useMutation({ mutationFn: () => acceptExternalInvitation({ data: { token } }), onSuccess: () => navigate({ to: "/external-portal/$token", params: { token } }), onError: (error: Error) => toast.error(error.message) });
  return <main className="mx-auto max-w-xl px-4 py-16"><Card><CardHeader><div className="mb-2 flex items-center gap-2 text-primary"><ShieldCheck className="size-5" /><span className="text-sm font-medium">SSM One</span></div><CardTitle>External collaboration invitation</CardTitle><CardDescription>Accept this invitation while signed in to activate only the access granted to your organization.</CardDescription></CardHeader><CardContent><Button onClick={() => accept.mutate()} disabled={accept.isPending}>{accept.isPending ? "Activating…" : "Accept secure access"}</Button></CardContent></Card></main>;
}

export function ExternalPortalWorkspace() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const portal = useQuery({ queryKey: ["external-portal", user?.id], enabled: Boolean(user?.id), queryFn: () => getExternalPortal({ data: undefined }) });
  if (portal.isLoading) return <main className="mx-auto max-w-6xl px-4 py-16 text-sm text-muted-foreground">Opening secure workspace…</main>;
  if (portal.isError || !portal.data) return <main className="mx-auto max-w-xl px-4 py-16"><Card><CardHeader><CardTitle>Access unavailable</CardTitle><CardDescription>{portal.error?.message ?? "Your access may have expired, been revoked, or not yet been activated."}</CardDescription></CardHeader><CardContent><Button variant="outline" onClick={() => void portal.refetch()}>Retry</Button></CardContent></Card></main>;
  const data = portal.data;
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-10"><header><div className="flex items-center gap-2 text-sm font-medium text-primary"><ShieldCheck className="size-4" />Private external workspace</div><h1 className="mt-2 text-2xl font-semibold">{data.party}</h1><p className="mt-1 text-sm text-muted-foreground">Signed in as {data.name}. Only specifically authorized records are listed.</p></header><ClientRequirementCard policy={data.intakePolicy} retry={() => void portal.refetch()} key={JSON.stringify([user?.id, data.requirementAccess.state, data.requirementAccess.accessScope])} access={data.requirementAccess} unavailableReason={data.protectedIntakeAvailability.reason} />{user && data.requirementAccess.state === "ACTIVE" && <ClientBaselineReviews key={user.id} actorId={user.id} />}<div className="grid gap-5 lg:grid-cols-2"><RecordCard icon={<FileLock2 className="size-4" />} title="Controlled shares" empty="No controlled shares are available.">{data.shares.map((share) => <Line key={share.id} title={`${share.snapshot_code} · ${share.source_entity_type}`} detail={`${share.share_mode.replaceAll("_", " ")} · ${share.permission}`} />)}</RecordCard><RecordCard icon={<FileCheck2 className="size-4" />} title="Transmittals" empty="No transmittals are available.">{data.transmittals.map((item) => <Line key={item.id} title={item.transmittal_number ?? "Transmittal"} detail={`${item.purpose} · ${item.status.replaceAll("_", " ")}`} />)}</RecordCard><RecordCard icon={<Send className="size-4" />} title="Review requests" empty="No review requests are available.">{data.reviews.map((review) => <ReviewLine key={`${review.id}:${review.updated_at}`} review={review} onSaved={() => queryClient.invalidateQueries({ queryKey: ["external-portal"] })} />)}</RecordCard><RecordCard icon={<UploadCloud className="size-4" />} title="Upload requests" empty="No upload requests are available.">{data.uploadRequests.map((item) => <Line key={item.id} title={item.request_code ?? "Upload request"} detail={`${item.requested_document} · ${item.status.replaceAll("_", " ")}`} />)}</RecordCard></div><RecordCard icon={<FileLock2 className="size-4" />} title="Data rooms" empty="No data rooms are available.">{data.rooms.map((room) => <Line key={room.id} title={room.title} detail={room.room_code ?? "Controlled room"} />)}</RecordCard></main>;
}
function ClientRequirementCard({ access, unavailableReason, policy, retry }: { policy: IntakePolicy | null; retry: () => void; access: { state: "ACTIVE" | "EXPIRED" | "REVOKED" | "NO_ACCESS"; expiresAt: string | null; accessScope: unknown }; unavailableReason: string }) {
  const submit = useServerFn(submitClientRequirement);
  const [draftPolicy, setDraftPolicy] = useState<IntakePolicy | null>(null);
  const effectivePolicy = policy ? draftPolicy ?? policy : null;
  const [wizardOpen, setWizardOpen] = useState(false);
  const [selectedParameters, setSelectedParameters] = useState<Array<{ id: string; value: string }>>([]);
  const [title, setTitle] = useState("");
  const [customerReference, setCustomerReference] = useState("");
  const [description, setDescription] = useState("");
  const generatedDescription = useRef("");
  const busy = useRef(false);
  const [posting, setPosting] = useState(false);
  const [pending, setPending] = useState<ReturnType<typeof clientRequirementIntakeSchema.parse> | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const stateLabel = access.state === "NO_ACCESS" ? "No granted client requirement access" : access.state === "ACTIVE" ? "Access verified" : access.state === "EXPIRED" ? "Access expired" : "Access revoked";
  const detail = access.state === "ACTIVE" ? `Your permitted requirement scope is active${access.expiresAt ? ` until ${new Date(access.expiresAt).toLocaleDateString()}` : ""}.` : access.state === "EXPIRED" ? "The permitted requirement access has expired. Ask your SSM One contact for a renewed, scoped invitation." : access.state === "REVOKED" ? "The permitted requirement access is no longer active. Ask your SSM One contact if access should be restored." : "No client-requirement scope has been granted to this workspace.";
  const clearDraft = () => { setVerifiedDraft(null); setDraftSession(v=>v+1); setDraftPolicy(null); generatedDescription.current = ""; setPending(null); setReceipt(null); setTitle(""); setCustomerReference(""); setDescription(""); setSelectedParameters([]); setWizardOpen(false); };
  const submitDraft = async () => {
    if (!protectedIntakeAvailability.available || access.state !== "ACTIVE" || !effectivePolicy) return;
    const scope = access.accessScope as { opportunityIds?: unknown; customerIds?: unknown } | null;
    const opportunityIds = scope?.opportunityIds;
    const customerIds = scope?.customerIds;
    if (!Array.isArray(opportunityIds) || opportunityIds.length !== 1 ||
      !Array.isArray(customerIds) || customerIds.length !== 1 ||
      typeof opportunityIds[0] !== "string" || typeof customerIds[0] !== "string") {
      return toast.error("This draft needs an unambiguous customer and opportunity scope.");
    }
    const [opportunityId] = opportunityIds;
    const [customerId] = customerIds;
    if (busy.current || wizardOpen) return;
    if (!navigator.onLine) return toast.error("Reconnect before submitting this requirement.");
    busy.current = true;
    setPosting(true);
    try {
      const payload = pending ?? clientRequirementIntakeSchema.parse({
        opportunityId, customerId, requestKey: clientRequirementRequestKey(null),
        title, customerReference: customerReference || null,
        description: reviewedSummary(description, generatedDescription.current,
          Boolean(generatedDescription.current), selectedParameters.length),
        guidedParameters: selectedParameters, intakePolicy: effectivePolicy,
      });
      if (payload.customerId !== customerId || payload.opportunityId !== opportunityId) {
        return toast.error("Check the original invitation before retrying.");
      }
      setPending(payload);
      const result = await submit({ data: payload });
      if (!result?.requirementId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.requirementId)) {
        throw new Error("No valid receipt returned. Check with Sales before starting another draft.");
      }
      clearDraft();
      setReceipt(result.requirementId);
    } catch (error) {
      toast.error(error instanceof Error && error.name !== "ZodError" ? error.message :
        "Check the requirement title, detail and parameter values.");
    } finally {
      busy.current = false;
      setPosting(false);
    }
  };
  const canDraft = access.state === "ACTIVE";
  const [working,setWorking]=useState(false);
  const [draftSession,setDraftSession]=useState(0);
  const [verifiedDraft,setVerifiedDraft]=useState<string|null>(null);
  const currentDraft = {title,customerReference,description,generated:generatedDescription.current,rows:selectedParameters,policy:effectivePolicy};
  const unsaved = verifiedDraft === null
    ? Boolean(title || customerReference || description || selectedParameters.length)
    : draftSnapshot(currentDraft) !== verifiedDraft;
  useEffect(()=>{
    if (!canDraft || (!unsaved && !pending && !working)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[canDraft,unsaved,pending,working]);
  const locked = working || posting || !!pending;
  const disabled = working || !protectedIntakeAvailability.available || !canDraft || !effectivePolicy || posting || wizardOpen;
  return <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="size-4" />Client requirements</CardTitle><CardDescription>{detail}</CardDescription></CardHeader><CardContent className="space-y-4"><div className="flex items-center gap-2 text-sm font-medium"><ShieldAlert className="size-4 text-muted-foreground" />{stateLabel}</div><Button variant="outline" disabled={!canDraft || locked || !effectivePolicy} onClick={() => { setDraftPolicy(effectivePolicy); setWizardOpen(true); }}>Guided Requirement Wizard</Button>
    {canDraft && effectivePolicy && <ClientSpecReview draft={{...currentDraft,policy:effectivePolicy}} disabled={locked||wizardOpen} onApply={(rows,notes)=>{
      setDraftPolicy(effectivePolicy);setSelectedParameters(rows);setDescription(notes);generatedDescription.current="";
    }}/>}
    {canDraft && !effectivePolicy && <p role="alert">Check the assigned customer, opportunity and intake settings. <Button variant="link" onClick={retry}>Retry intake settings</Button></p>}
    {canDraft && effectivePolicy && <p className="text-sm text-muted-foreground">Intake revision {effectivePolicy.revision} · {effectivePolicy.groups.length} groups</p>}
    {canDraft && draftPolicy && policy && draftPolicy.revision !== policy.revision && <p role="status">This draft keeps its original groups. Start a new draft to use revision {policy.revision}.</p>}<div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-medium text-muted-foreground">Requirement title</p><input disabled={!canDraft || locked} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm disabled:opacity-50" placeholder="Requirement title" /></div><div><p className="text-xs font-medium text-muted-foreground">Customer reference</p><input disabled={!canDraft || locked} value={customerReference} onChange={(event) => setCustomerReference(event.target.value)} className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm disabled:opacity-50" placeholder="Customer reference" /></div></div><div><p className="text-xs font-medium text-muted-foreground">Requirement detail</p><Textarea disabled={!canDraft || locked} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1" placeholder="Requirement detail" /></div><p className="text-sm text-muted-foreground">{disabled && canDraft ? "Save privately to resume later. " : ""}{unavailableReason}</p><div className="flex gap-2"><Button disabled={disabled} onClick={() => void submitDraft()}>{posting ? "Submitting…" : pending ? "Retry original submission" : "Submit client requirement"}</Button>
    <Button variant="outline" disabled={!canDraft || posting || working || wizardOpen} onClick={() => {
      if (pending ? window.confirm("Have you checked this request with Sales? A new draft will lose the original retry key.")
        : !unsaved || window.confirm("Discard unsaved changes and start a new draft? Your last private save will remain available.")) clearDraft();
    }}>Start new draft</Button></div>
    {canDraft && effectivePolicy && !receipt && <PrivateDraft key={draftSession} scope={access.accessScope}
      body={{...currentDraft,policy:effectivePolicy}} onVerified={saved=>{setVerifiedDraft(draftSnapshot(saved));setDraftPolicy(saved.policy);}}
      disabled={locked || wizardOpen} setWorking={setWorking} restore={saved=>{
        setTitle(saved.title);setCustomerReference(saved.customerReference);setDescription(saved.description);
        generatedDescription.current=saved.generated;setSelectedParameters(saved.rows);setDraftPolicy(saved.policy);
      }}/>}
    {pending && !posting && <p role="alert" className="break-all">Unconfirmed request {pending.requestKey}. Retry sends the same answers. Check with Sales before leaving this page.</p>}
    {receipt && <p role="status" className="break-all">Submitted requirement {receipt}</p>}{canDraft && selectedParameters.length > 0 && (
    <details className="rounded-md border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        Selected wizard parameters ({selectedParameters.length})
      </summary>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {selectedParameters.map(({ id, value }) => (
          <div key={id} className="contents">
            <dt className="font-medium"><ParameterLabel id={id} /></dt>
            <dd className="whitespace-pre-wrap break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )}<GuidedRequirementWizardDialog
    policy={effectivePolicy ?? undefined}
    open={canDraft && Boolean(effectivePolicy) && wizardOpen}
    readSelections={() => selectedParameters.map((row) => ({ ...row, included: true }))}
    onOpenChange={setWizardOpen}
    onClearSelections={(ids) => {
      if (!selectedParameters.length || ids.length !== selectedParameters.length ||
          selectedParameters.some((row, index) => row.id !== ids[index])) {
        return "The selection changed. Reopen the wizard before removing these parameters.";
      }
      try {
        const notes = reviewedSummary(description, generatedDescription.current,
          Boolean(generatedDescription.current), 0, true);
        setDescription(notes);
        setSelectedParameters([]);
        generatedDescription.current = "";
      } catch (error) {
        return error instanceof Error ? error.message : "Review the edited parameter list before removing it.";
      }
    }}
    onApplyDraft={(fields) => {
      const parsed = readEnquiryGuidedParameters(fields.requirementSummary);
      const complete = parsed.length === fields.selectedParameters.length &&
        parsed.every((row, i) => row.id === fields.selectedParameters[i].id && row.value === fields.selectedParameters[i].value);
      const summary = complete ? fields.requirementSummary :
        fields.summaryWithoutRows || "Guided requirement draft";
      if (summary.length > 12000 && (!description.trim() || description === generatedDescription.current)) {
        return "Shorten the additional guided details before applying this draft.";
      }
      let manual = description;
      if (description.trim() && description !== generatedDescription.current && generatedDescription.current) {
        try {
          manual = reviewedSummary(description, generatedDescription.current, true, fields.selectedParameters.length);
        } catch (error) {
          return error instanceof Error ? error.message : "Review your draft before replacing parameters.";
        }
      }
      setSelectedParameters(fields.selectedParameters);
      setTitle((current) => current.trim() ? current : fields.projectTitle);
      if (!description.trim() || description === generatedDescription.current) {
        generatedDescription.current = summary;
        setDescription(summary);
      } else if (manual !== description) {
        generatedDescription.current = "";
        setDescription(manual);
      }
    }}
  /></CardContent></Card>;
}
function InputUnavailable({ placeholder }: { placeholder: string }) { return <input disabled className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm opacity-50" placeholder={placeholder} />; }
function RecordCard({ icon, title, empty, children }: { icon: React.ReactNode; title: string; empty: string; children: React.ReactNode[] }) { return <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base">{icon}{title}</CardTitle></CardHeader><CardContent className="space-y-3">{children.length ? children : <p className="text-sm text-muted-foreground">{empty}</p>}</CardContent></Card>; }
function Line({ title, detail }: { title: string; detail: string }) { return <div className="border-b pb-3 last:border-0 last:pb-0"><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>; }
function ReviewLine({ review, onSaved }: { review: { id: string; request_type: string; revision_reference: string | null; status: string; response: string | null; updated_at: string }; onSaved: () => void }) { const [response, setResponse] = useState(review.response ?? ""); const closed = ["ACCEPTED", "REJECTED", "CLOSED"].includes(review.status); const mutation = useMutation({ mutationFn: () => respondToExternalReview({ data: { reviewId: review.id, reviewUpdatedAt: review.updated_at, response, status: "RESPONDED" } }), onSuccess: () => { toast.success("Response submitted for internal review"); onSaved(); }, onError: (error: Error) => toast.error(error.message) }); return <div className="space-y-2 border-b pb-3 last:border-0 last:pb-0"><Line title={review.request_type} detail={`${review.revision_reference ?? "No revision reference"} · ${review.status.replaceAll("_", " ")}`} /><Textarea disabled={closed} value={response} onChange={(event) => setResponse(event.target.value)} placeholder="Provide your response" /><Button size="sm" onClick={() => mutation.mutate()} disabled={closed || !response.trim() || mutation.isPending}>{mutation.isPending ? "Sending…" : "Submit response"}</Button></div>; }
