import type { SubmittedAnswerSource } from "@/lib/master-specification";
import { SubmittedAnswerImport } from "./SubmittedAnswerImport";
import {policySchema as submittedIntakePolicy} from "@/lib/intake-policy";
import { FeasibilitySchedulePreview } from "@/components/projects/FeasibilitySchedulePreview";
import { Link } from "@tanstack/react-router";
import { opportunityProject } from "@/lib/opportunity-project";
import { salesSpecificationLink } from "@/lib/sales-specification-link";
import type { salesHandoverInputSchema } from "@/lib/sales-handover-contract";
import { readSalesRegister } from "@/lib/sales-register";
import { reviewRevision } from "./review-revision";
import { readbackWarning } from "@/lib/specification-readback";
import { useIntakePolicy } from "./useIntakePolicy";
import { RevisionParameterLabel } from "@/components/sales/RevisionParameterLabel";
import { reviewedSummary } from "@/lib/guided-requirement-bridge";
import { ParameterChanges, type EditableParameter } from "./ParameterChanges";
import { ParameterLabel } from "./EnquiryRequirements";
import { GuidedRequirementWizardDialog } from "./GuidedRequirementWizardDialog";
import {
  readSalesHandoverEnquiry,
  submitSalesFeasibilityHandover,
} from "@/lib/sales-handover.functions";
import { SalesCommercialAuthorization } from "./SalesCommercialAuthorization";
import { SalesBaselineLock } from "./SalesBaselineLock";
import { SalesProjectStart } from "./SalesProjectStart";
import { useEffect, useMemo, useRef, useState } from "react";
import { SalesBaselineReview } from "./SalesBaselineReview";
import { EnquiryComparison, type EnquiryComparisonProps } from "./EnquiryComparison";
import { CustomerBaselineDrafts } from "./CustomerBaselineDrafts";
import { SharedFeasibilityAnalysis } from "./SharedFeasibilityAnalysis";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { saveMasterSpecification } from "@/lib/master-specifications.functions";
import { salesFeasibilityHandoverAvailability } from "@/lib/client-requirement-intake";
import {
  MASTER_SPECIFICATION_TBC,
  draftFromSpecificationData,
  masterSpecificationDraftSchema,
  type MasterSpecificationDraft,
} from "@/lib/master-specification";
import type {
  CustomerRequirement,
  FeasibilityProvenanceState,
  FeasibilityReview,
  MasterSpecificationSummary,
  SalesOpportunity,
} from "@/lib/sales";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  actorId?: string;
  handovers?: import("@/lib/sales").SalesHandover[];
  clientProjects?: import("@/lib/projects").Project[] | null;
  baselines?: import("@/lib/sales").RequirementBaseline[];
  opportunity: SalesOpportunity | null;
  initialView?: "overview" | "feasibility" | "handover";
  specificationConflict?: boolean;
  specification: MasterSpecificationSummary | null;
  requirements: CustomerRequirement[];
  reviews: FeasibilityReview[];
  departments: Array<{ id: string; name: string; code: string | null }>;
  employees: Array<{ user_id: string; display_name: string | null; official_email: string | null }>;
  feasibilityProvenance: FeasibilityProvenanceState;
  sourceEnquiry?: EnquiryComparisonProps["sourceEnquiry"];
  onOpenSourceEnquiry?: () => void;
  onViewSpecification: () => void;
  onOpenChange: (open: boolean) => void;
  allowExample?: boolean;
};

type Version = {
  id: string;
  version_number: number;
  change_summary: string | null;
  created_at: string;
  specification_data: unknown;
};

const label = (value: string) => value.replaceAll("_", " ");
const text = (value: string | null | undefined) => value?.trim() || "Not recorded";

function initialDraft(opportunity: SalesOpportunity, existing: unknown): MasterSpecificationDraft {
  const saved = draftFromSpecificationData(existing);
  if (saved) return saved;
  return {
    proposedName: opportunity.name || MASTER_SPECIFICATION_TBC,
    customerOrInternalOwner: opportunity.customer?.legal_name || MASTER_SPECIFICATION_TBC,
    industryApplication: opportunity.application || MASTER_SPECIFICATION_TBC,
    productFamily: opportunity.product_type || MASTER_SPECIFICATION_TBC,
    developmentScope: MASTER_SPECIFICATION_TBC,
    workstreams: ["HARDWARE"],
    requirementSummary: opportunity.name || MASTER_SPECIFICATION_TBC,
    powerAndUnits: MASTER_SPECIFICATION_TBC,
    interfaces: MASTER_SPECIFICATION_TBC,
    connectivityAndGnss: MASTER_SPECIFICATION_TBC,
    environmentAndIp: MASTER_SPECIFICATION_TBC,
    volumes: opportunity.estimated_volume || MASTER_SPECIFICATION_TBC,
    schedule: opportunity.target_timeline || MASTER_SPECIFICATION_TBC,
    requestedStandards: MASTER_SPECIFICATION_TBC,
    exclusions: MASTER_SPECIFICATION_TBC,
  };
}

function WorkspaceField({
  label: fieldLabel,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground">{fieldLabel}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm">{text(value)}</p>
    </div>
  );
}

type SavedRevision = Awaited<ReturnType<typeof saveMasterSpecification>>;

function SpecificationEditor({
  requirements,
  actorId,
  opportunity,
  specification,
  version,
  onSaved,
}: {
  opportunity: SalesOpportunity;
  specification: MasterSpecificationSummary | null;
  version: Version | null;
  actorId?: string;
  requirements: CustomerRequirement[];
  onSaved: (receipt: SavedRevision) => void;
}) {
  const intake = useIntakePolicy(actorId, true);
  const save = useServerFn(saveMasterSpecification);
  const [saving, setSaving] = useState(false);
  const draft = useMemo(
    () => initialDraft(opportunity, version?.specification_data),
    [opportunity, version?.specification_data],
  );

  const [wizardOpen, setWizardOpen] = useState(false);
  const [parameters, setParameters] = useState<EditableParameter[]>(() =>
    (draft.guidedParameters ?? []).map(({ id, value }) => ({ id, value, included: true })),
  );
  const [pins,setPins]=useState<SubmittedAnswerSource[]>(draft.submittedAnswerSources ?? []);
  function addSource(source:string,pin:SubmittedAnswerSource) {
    setPins(current=>current.some(row=>row.requirementId===pin.requirementId && row.revision===pin.revision) ? current : [...current,pin]);
    setImports(old=>[...new Set([...old,source])]);
  }
  const [imports,setImports]=useState<string[]>([]);
  const wizardSource = useRef<EditableParameter[]>([]);
  function reviewWizardRows(ids: string[], incoming: Array<{ id: string; value: string }>) {
    const active = parameters.filter(row => row.included);
    if (saving || parameters !== wizardSource.current || !Array.isArray(ids) ||
        ids.length !== active.length || active.some((row, index) => ids[index] !== row.id)) {
      return "This revision changed. Reopen the wizard to review the latest rows.";
    }
    const answers = new Map(incoming.map(row => [row.id, row.value]));
    const existing = new Set(parameters.map(row => row.id));
    setParameters([
      ...parameters.map(row => ({
        ...row,
        included: answers.has(row.id),
        value: answers.get(row.id) ?? row.value,
      })),
      ...incoming.filter(row => !existing.has(row.id)).map(row => ({ ...row, included: true })),
    ]);
    toast.success("Parameters updated in the draft. Review changes before saving a new revision.");
  }
  const missingValue = parameters.find((row) => row.included && !row.value.trim());
  function patchRow(index: number, change: Partial<Pick<EditableParameter, "included" | "value">>) {
    setParameters((rows) => rows.map((row, i) => i === index ? { ...row, ...change } : row));
  }
  const [workstreams, setWorkstreams] = useState<string[]>(draft.workstreams);
  useEffect(() => setWorkstreams(draft.workstreams), [draft.workstreams]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || missingValue) return;
    const form = new FormData(event.currentTarget);
    try {
      const nextDraft = masterSpecificationDraftSchema.parse({
        proposedName: String(form.get("proposedName") ?? "").trim(),
        customerOrInternalOwner: String(form.get("customerOrInternalOwner") ?? "").trim(),
        industryApplication: String(form.get("industryApplication") ?? "").trim(),
        productFamily: String(form.get("productFamily") ?? "").trim(),
        developmentScope: String(form.get("developmentScope") ?? "").trim(),
        workstreams,
        requirementSummary: reviewedSummary(
          String(form.get("requirementSummary") ?? "").trim(),
          draft.requirementSummary,
          Boolean(draft.guidedParameters?.length),
          parameters.filter((row) => row.included).length,
        ),
        submittedAnswerSources: pins.length ? pins : undefined,
        guidedParameters: parameters.length
          ? parameters.flatMap(({ id, value, included }) => included ? [{ id, value: value.trim() }] : [])
          : undefined,
        powerAndUnits: String(form.get("powerAndUnits") ?? draft.powerAndUnits).trim(),
        interfaces: String(form.get("interfaces") ?? draft.interfaces).trim(),
        connectivityAndGnss: String(form.get("connectivityAndGnss") ?? draft.connectivityAndGnss).trim(),
        environmentAndIp: String(form.get("environmentAndIp") ?? draft.environmentAndIp).trim(),
        volumes: String(form.get("volumes") ?? draft.volumes).trim(),
        schedule: String(form.get("schedule") ?? draft.schedule).trim(),
        requestedStandards: String(form.get("requestedStandards") ?? draft.requestedStandards).trim(),
        exclusions: String(form.get("exclusions") ?? draft.exclusions).trim(),
      });
      const changeSummary = String(form.get("changeSummary") ?? "").trim();
      if ([changeSummary,...imports].join(" · ").length>1000) return toast.error("Shorten the revision summary to include the source references within 1,000 characters.");
      if (!changeSummary) return toast.error("Add a short description of this revision.");
      setSaving(true);
      const receipt = await save({
        data: {
          specificationId: specification?.id ?? null,
          opportunityId: opportunity.id,
          expectedVersion: specification?.current_version ?? 0,
          changeSummary: [changeSummary,...imports].join(" · "),
          draft: nextDraft,
        },
      });
      const warning = readbackWarning(receipt);
      if (warning) toast.warning(warning, { duration: Infinity, closeButton: true });
      else toast.success(`${receipt.specificationNumber} revision ${receipt.versionNumber} saved`);
      onSaved(receipt);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the specification revision.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput name="proposedName" label="Proposed name" defaultValue={draft.proposedName} />
        <TextInput
          name="customerOrInternalOwner"
          label="Customer / owner"
          defaultValue={draft.customerOrInternalOwner}
        />
        <TextInput
          name="industryApplication"
          label="Industry / application"
          defaultValue={draft.industryApplication}
        />
        <TextInput name="productFamily" label="Product family" defaultValue={draft.productFamily} />
      </div>
      <TextAreaInput
        name="developmentScope"
        label="Development scope"
        defaultValue={draft.developmentScope}
      />
      <fieldset>
        <legend className="text-sm font-medium">Engineering workstreams</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {["HARDWARE", "FIRMWARE", "MECHANICAL", "TEST", "MANUFACTURING"].map((item) => (
            <label className="flex items-center gap-2 text-sm" key={item}>
              <input
                type="checkbox"
                checked={workstreams.includes(item)}
                onChange={(event) =>
                  setWorkstreams((current) =>
                    event.target.checked
                      ? [...current, item]
                      : current.filter((value) => value !== item),
                  )
                }
              />
              {label(item)}
            </label>
          ))}
        </div>
      </fieldset>
      <TextAreaInput
        name="requirementSummary"
        label="Requirement summary"
        defaultValue={draft.requirementSummary}
      />
      {actorId && requirements.length>0 && <SubmittedAnswerImport actor={actorId} requirements={requirements}
        load={loadSubmittedRevision} existing={parameters} original={draft.guidedParameters ?? []} disabled={saving || wizardOpen}
        onReplace={(id,value,source,pin)=>{
          setParameters(current=>current.map(row=>row.id===id && row.included ? {...row,value} : row));
          addSource(source,pin);
        }}
        onAdd={(rows,source,pin)=>{
          setParameters([...parameters,...rows.map(row=>({...row,included:true}))]);
          addSource(source,pin);
        }}/>}
      {imports.map(source=><p key={source} className="text-xs text-muted-foreground">{source}</p>)}
      <Button type="button" variant="outline" disabled={saving || Boolean(actorId && !intake.policy)} onClick={() => { wizardSource.current = parameters; setWizardOpen(true); }}>
        Add parameters from wizard
      </Button>
      <p className="text-xs text-muted-foreground">
        Review additions, changed values and exclusions below. Changes stay in this draft until you save a new revision.
      </p>
      {intake.failed && <Button type="button" variant="link" onClick={intake.retry}>Retry intake settings</Button>}
      <GuidedRequirementWizardDialog
        policy={intake.policy}
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        readSelections={() => parameters}
        onClearSelections={ids => reviewWizardRows(ids, [])}
        onApplyDraft={({ selectedParameters }, restored) => {
          if (restored !== undefined) {
            if (!selectedParameters.length) return "Review the selection before removing all parameters.";
            return reviewWizardRows(restored, selectedParameters);
          }
          // Older wizard messages without restore metadata may only add new IDs.
          const existing = new Set(parameters.map(({ id }) => id));
          const additions = selectedParameters.filter(({ id }) => !existing.has(id));
          if (!additions.length) return "Select a new parameter. Edit existing rows in the revision form.";
          setParameters([...parameters, ...additions.map(row => ({ ...row, included: true }))]);
          toast.success("New parameters added for review. Save the revision to keep them.");
        }}
      />
      {!!parameters.length && (
        <details className="rounded border p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Guided parameters ({parameters.length})
          </summary>
          <p className="mt-2 text-muted-foreground">
            Edit a value or uncheck a row to leave it out of the new revision. The original wizard list is stored as reviewed rows instead of being repeated in the summary.
          </p>
          <dl className="mt-2 divide-y">
            {parameters.map(({ id, value, included }, index) => (
              <div key={`${id}-${index}`} className="grid grid-cols-2 gap-3 py-2">
                <dt className="font-medium">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={"guided-include-" + index} checked={included} onChange={(e) => patchRow(index, { included: e.target.checked })} aria-label={"Include " + id} />
                    <ParameterLabel id={id} />
                  </label>
                </dt>
                <dd>
                  <Textarea name={"guided-value-" + index} aria-label={"Value for " + id} value={value} onChange={(e) => patchRow(index, { value: e.target.value })} maxLength={2000} />
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <details className="rounded border p-3">
        <summary className="cursor-pointer font-medium">Specification details</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TextInput name="powerAndUnits" label="Power / units" defaultValue={draft.powerAndUnits} />
          <TextInput name="interfaces" label="Interfaces" defaultValue={draft.interfaces} />
          <TextInput name="connectivityAndGnss" label="Connectivity / GNSS" defaultValue={draft.connectivityAndGnss} />
          <TextInput name="environmentAndIp" label="Environment / IP" defaultValue={draft.environmentAndIp} />
          <TextInput name="volumes" label="Volumes" defaultValue={draft.volumes} />
          <TextInput name="schedule" label="Schedule" defaultValue={draft.schedule} />
          <TextInput name="requestedStandards" label="Requested standards" defaultValue={draft.requestedStandards} />
          <TextInput name="exclusions" label="Exclusions" defaultValue={draft.exclusions} />
        </div>
      </details>
      <ParameterChanges before={draft.guidedParameters ?? []} rows={parameters} />
      {missingValue && (
        <p role="alert">Enter a value for {missingValue.id} or uncheck it to exclude the requirement.</p>
      )}
      <TextAreaInput name="changeSummary" label="What changed in this revision?" defaultValue="" />
      <Button type="submit" disabled={saving || Boolean(missingValue) || workstreams.length === 0}>
        {saving
          ? "Saving revision…"
          : specification
            ? "Save new revision"
            : "Add Master Specification"}
      </Button>
    </form>
  );
}
function TextInput({
  name,
  label: fieldLabel,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue: string;
}) {
  return (
    <div>
      <Label htmlFor={name}>{fieldLabel}</Label>
      <Input id={name} name={name} defaultValue={defaultValue} maxLength={2000} required />
    </div>
  );
}
function TextAreaInput({
  name,
  label: fieldLabel,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue: string;
}) {
  return (
    <div>
      <Label htmlFor={name}>{fieldLabel}</Label>
      <Textarea id={name} name={name} defaultValue={defaultValue} maxLength={12000} required />
    </div>
  );
}
function FeasibilityHandoverDialog({
  open,
  onOpenChange,
  departments,
  employees,
  actorId,
  opportunity,
  version,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  departments: Props["departments"];
  employees: Props["employees"];
  actorId?: string;
  opportunity: SalesOpportunity | null;
  version: Version | null;
}) {
  const queryClient = useQueryClient();
  const read = useServerFn(readSalesHandoverEnquiry);
  const send = useServerFn(submitSalesFeasibilityHandover);
  const [locked, setLocked] = useState(false);
  const pending = useRef<typeof salesHandoverInputSchema._output | null>(null);
  const source = draftFromSpecificationData(version?.specification_data);
  const enquiryId = opportunity?.enquiry_id;
  const customerId = opportunity?.customer?.id;
  const enquiry = useQuery({
    queryKey: ["sales-handover-enquiry", actorId, enquiryId, customerId],
    queryFn: () => read({ data: { enquiryId: enquiryId!, customerId: customerId! } }),
    enabled: Boolean(open && actorId && enquiryId && customerId && version && source),
    retry: false,
  });
  const refresh = useMutation({
    mutationFn: () => queryClient.invalidateQueries(
      { queryKey: ["sales_overview", actorId] }, { throwOnError: true },
    ),
    onSuccess: () => onOpenChange(false),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (data: typeof salesHandoverInputSchema._output) => send({ data }),
    onSuccess: () => refresh.mutate(),
    retry: false,
  });
  const busy = mutation.isPending || refresh.isPending;
  const directory = useQuery({
    queryKey: ["sales-reviewer-directory", actorId],
    enabled: Boolean(open && actorId && !actorId.startsWith("user-")),
    retry: false,
    queryFn: () => readSalesRegister((start, end) => supabase.from("employees")
      .select("id,user_id,display_name,official_email,employee_departments!employee_departments_employee_id_fkey(department_id)", {count:"exact"})
      .eq("employment_status", "ACTIVE").not("user_id", "is", null)
      .order("display_name").order("id").range(start, end)),
  });
  const candidates = (departmentId: string) => {
    if (!actorId || actorId.startsWith("user-")) return employees;
    if (!departmentId || !directory.isSuccess) return [];
    return directory.data.data.flatMap(person => person.user_id &&
      person.employee_departments.some(link => link.department_id === departmentId)
      ? [{...person,user_id:person.user_id}] : []);
  };
  const [routing, setRouting] = useState([{ departmentId: "", reviewerUserId: "" }]);
  useEffect(() => {
    if (!open) {
      setRouting([{ departmentId: "", reviewerUserId: "" }]);
      pending.current = null;
      mutation.reset();
      refresh.reset();
      setLocked(false);
    }
  }, [open]);
  const updateRouting = (index: number, field: "departmentId" | "reviewerUserId", value: string) =>
    setRouting(rows => rows.map((row, at) => at !== index ? row : field === "departmentId"
      ? {departmentId:value, reviewerUserId:""} : {...row, reviewerUserId:value}));
  const validRouting = routing.every(row =>
    departments.some(team => team.id === row.departmentId) &&
    candidates(row.departmentId).some(person => person.user_id === row.reviewerUserId));
  const sameSource = !pending.current || (pending.current.masterSpecificationVersionId === version?.id &&
    pending.current.expectedEnquiryUpdatedAt === enquiry.data && pending.current.customerId === customerId &&
    pending.current.enquiryId === enquiryId);
  const ready = Boolean(sameSource && actorId && !actorId.startsWith("user-") && directory.isSuccess &&
    !directory.isFetching && validRouting && enquiry.isSuccess && !enquiry.isFetching && enquiry.data &&
    version && source && customerId && enquiryId);
  return (
    <Dialog open={open} onOpenChange={value => !busy && onOpenChange(value)}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto sm:w-full">
        <DialogHeader>
          <DialogTitle>Send for feasibility</DialogTitle>
          <DialogDescription>
            Assign department reviewers to the saved specification revision.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            The handover records the requirement and notifies the assigned reviewers.
          </p>
          {directory.isFetching && <p role="status">Checking active department members…</p>}
          {directory.isError && <div role="alert">Reviewer memberships unavailable.
            <Button type="button" variant="link" onClick={() => void directory.refetch()}>Retry memberships</Button>
          </div>}
          {routing.map((row, index) => (
            <fieldset disabled={locked} key={index} className="space-y-3 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">Team {index + 1}</legend>
              <div>
                <Label htmlFor={`feasibility-department-${index}`}>Department {index + 1}</Label>
                <select
                  id={`feasibility-department-${index}`}
                  className="mt-1 flex h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={row.departmentId}
                  onChange={(event) => updateRouting(index, "departmentId", event.target.value)}
                >
                  <option value="">Choose a department</option>
                  {departments.map((department) => (
                    <option
                      key={department.id}
                      value={department.id}
                      disabled={routing.some(
                        (other, at) => at !== index && other.departmentId === department.id,
                      )}
                    >
                      {department.name}
                      {department.code ? ` · ${department.code}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor={`feasibility-reviewer-${index}`}>
                  Intended reviewer {index + 1}
                </Label>
                <select
                  id={`feasibility-reviewer-${index}`}
                  className="mt-1 flex h-10 w-full rounded-md border bg-background px-3 text-sm"
                  disabled={!row.departmentId || directory.isFetching || directory.isError}
                  value={candidates(row.departmentId).some(person => person.user_id === row.reviewerUserId) ? row.reviewerUserId : ""}
                  onChange={(event) => updateRouting(index, "reviewerUserId", event.target.value)}
                >
                  <option value="">Choose an intended reviewer</option>
                  {candidates(row.departmentId).map((employee) => (
                    <option
                      key={employee.user_id}
                      value={employee.user_id}
                      disabled={routing.some(
                        (other, at) => at !== index && other.reviewerUserId === employee.user_id,
                      )}
                    >
                      {employee.display_name ?? employee.official_email ?? "Employee"}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {directory.isSuccess && row.departmentId && !candidates(row.departmentId).length
                    ? "No active reviewers are visible for this department."
                    : "Department membership is checked again when sending."}
                </p>
              </div>
              {routing.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove team ${index + 1}`}
                  onClick={() => setRouting((rows) => rows.filter((_, at) => at !== index))}
                >
                  Remove team
                </Button>
              )}
            </fieldset>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              locked || directory.isFetching ||
              routing.length >= departments.length ||
              !validRouting
            }
            onClick={() =>
              setRouting((rows) => [...rows, { departmentId: "", reviewerUserId: "" }])
            }
          >
            Add department
          </Button>
          <div>
            <Label htmlFor="feasibility-due">Due date</Label>
            <Input id="feasibility-due" disabled placeholder="Not available" />
            <p className="mt-1 text-xs text-muted-foreground">
              {salesFeasibilityHandoverAvailability.dueDateDetail}
            </p>
          </div>
          <section className="border p-3 text-sm">
            <p className="font-medium">{enquiry.data ? "Source verified" : "Not ready to send"}</p>
            <p className="mt-1 text-muted-foreground">
              {enquiry.data
                ? "The linked enquiry and saved specification revision will be checked again on send."
                : salesFeasibilityHandoverAvailability.detail}
            </p>
          </section>
          {mutation.isSuccess && (
            <div role="status" className="space-y-2 rounded-md border p-3 text-sm">
              <p>Handover confirmed for {mutation.data.review_ids.length} assigned review(s).</p>
              {refresh.isPending && <p>Refreshing Sales…</p>}
              {refresh.isError && <>
                <p>Sales refresh failed. The assignment was saved. Do not send it again.</p>
                <Button type="button" variant="outline" onClick={() => refresh.mutate()}>Retry Sales refresh</Button>
              </>}
            </div>
          )}
          {!mutation.isSuccess && !sameSource && <p role="alert">Source changed. Check the saved handover before trying again.</p>}
          {mutation.isError && (
            <p role="alert" className="text-sm">
              {mutation.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button
              type="button"
              disabled={
                !ready || busy || mutation.isSuccess
              }
              onClick={() => {
                if (
                  !ready ||
                  !opportunity ||
                  !enquiryId ||
                  !customerId ||
                  !version ||
                  !source ||
                  !enquiry.data
                )
                  return;
                pending.current ??= {
                  enquiryId,
                  opportunityId: opportunity.id,
                  customerId,
                  masterSpecificationVersionId: version.id,
                  expectedEnquiryUpdatedAt: enquiry.data,
                  requestKey: crypto.randomUUID(),
                  title: source.proposedName,
                  summary: source.requirementSummary,
                  customerReference: null,
                  teams: routing,
                };
                setLocked(true);
                mutation.mutate(pending.current);
              }}
            >
              {mutation.isSuccess ? "Handover confirmed" : mutation.isPending
                ? "Sending…"
                : mutation.isError
                  ? "Retry handover"
                  : "Send for feasibility"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
export function OpportunityDetail({
  actorId,
  baselines = [],
  handovers = [],
  clientProjects = null,
  initialView = "overview",
  opportunity,
  specification: candidate,
  specificationConflict = false,
  requirements,
  reviews,
  departments,
  employees,
  feasibilityProvenance,
  onViewSpecification,
  sourceEnquiry, onOpenSourceEnquiry,
  onOpenChange,
  allowExample = false,
}: Props) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("overview");
  const [editingSpecification, setEditingSpecification] = useState(false);
  const [refreshState, setRefreshState] = useState<{ opportunityId: string; pending: boolean; receipt: SavedRevision } | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const link = salesSpecificationLink(opportunity, candidate ? [candidate] : []);
  const conflict = specificationConflict || Boolean(candidate && !link.specification);
  const specification = conflict ? null : link.specification;
  const version = useQuery({
    queryKey: [
      "opportunity-specification-version",
      actorId,
      specification?.id,
      specification?.current_version,
    ],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("master_specification_versions")
        .select("id,version_number,change_summary,created_at,specification_data")
        .eq("specification_id", specification?.id)
        .eq("version_number", specification?.current_version)
        .single();
      if (error) throw error;
      return data as Version;
    },
    enabled: Boolean(specification?.id),
    retry: false,
  });
  const saved = refreshState?.opportunityId === opportunity?.id ? refreshState : null;
  const confirmed = saved && specification && specification.id === saved.receipt.specificationId && version.isSuccess && version.data &&
    version.data.version_number === specification.current_version &&
    (version.data.version_number > saved.receipt.versionNumber ||
      (version.data.version_number === saved.receipt.versionNumber && version.data.id === saved.receipt.versionId));
  const specificationRefresh = confirmed ? null : saved;
  const reviewSource =
    !specificationRefresh &&
    actorId &&
    version.isSuccess &&
    specification &&
    specification.opportunity_id === opportunity?.id &&
    specification.customer_id === opportunity.customer?.id &&
    version.data.version_number === specification.current_version
      ? draftFromSpecificationData(version.data.specification_data)
      : null;
  const kickoff = opportunityProject(opportunity, requirements, baselines, handovers, clientProjects);
  const linkedRequirements = requirements.filter((item) => item.opportunity_id === opportunity?.id &&
    item.customer_id === opportunity?.customer?.id);
  const revisionOf = (row: FeasibilityReview) => reviewRevision(row,
    linkedRequirements.find(req => req.id === row.requirement_id)?.current_revision,
    reviewSource && version.data ? {number:version.data.version_number, id:version.data.id} : undefined);
  const linkedReviews = reviews.filter((review) =>
    linkedRequirements.some((requirement) => requirement.id === review.requirement_id),
  );
  const currentLinkedReviews = linkedReviews.filter(row => revisionOf(row) === "current");
  useEffect(() => {
    setActiveTab(initialView === "overview" ? "overview" : "feasibility");
    setHandoverOpen(Boolean(opportunity) && initialView === "handover");
    setEditingSpecification(false);
  }, [opportunity?.id, initialView]);
  const saveComplete = async (receipt: SavedRevision) => {
    if (!opportunity) return;
    const opportunityId = opportunity.id;
    setEditingSpecification(false);
    setRefreshState({ opportunityId, pending: true, receipt });
    try {
      await queryClient.invalidateQueries({ queryKey: ["sales_overview"] }, { throwOnError: true });
      await queryClient.invalidateQueries({
        queryKey: ["opportunity-specification-version", actorId, receipt.specificationId],
      }, { throwOnError: true });
    } catch {
      // Keep the receipt available for readback retry.
    } finally {
      setRefreshState((current) => current?.receipt === receipt ? { ...current, pending: false } : current);
    }
  };
  return (
    <>
      <Dialog open={Boolean(opportunity)} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92vh] w-[calc(100%-1rem)] max-w-7xl overflow-x-hidden overflow-y-auto sm:w-full sm:max-w-7xl">
          <DialogHeader>
            <DialogTitle>{opportunity?.opportunity_number ?? "Opportunity"}</DialogTitle>
            <DialogDescription>
              {opportunity?.customer?.legal_name ?? "Customer not linked"} · {opportunity?.name}
            </DialogDescription>
          </DialogHeader>
          {opportunity && (
            <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 space-y-4">
              <TabsList className="h-auto max-w-full overflow-x-auto">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="customer-inputs">Customer inputs</TabsTrigger>
                <TabsTrigger value="feasibility">Feasibility</TabsTrigger>
                <TabsTrigger value="history">History</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <section className="grid gap-3 border p-3 sm:grid-cols-2">
                  <WorkspaceField label="Customer" value={opportunity.customer?.legal_name} />
                  <WorkspaceField label="Status" value={label(opportunity.status)} />
                  <WorkspaceField label="Stage" value={label(opportunity.stage)} />
                  {onOpenSourceEnquiry && <div><Button type="button" size="sm" variant="outline" onClick={onOpenSourceEnquiry}>Open source enquiry</Button></div>}
                  <WorkspaceField label="Owner" value="Not assigned" />
                  <WorkspaceField label="Next action" value={opportunity.next_action} />
                </section>
                <section className="mt-4 border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-medium">Project status</h3>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab("feasibility")}
                    >
                      Open shared analysis
                    </Button>
                  </div>
                  {kickoff === "unverified" ? (
                    <p role="status" className="mt-2 text-sm">
                      Project records found. The handover or project access could not be verified.
                    </p>
                  ) : kickoff ? (
                    <div className="mt-2 space-y-2 text-sm">
                      <p>Project started · {kickoff.project.name}</p>
                      <p>Started from {kickoff.baseline.baseline_number} · {kickoff.requirement.requirement_number} · revision {kickoff.baseline.revision_number}</p>
                      <Button asChild variant="outline" size="sm">
                        <Link to="/projects/$projectId" params={{ projectId: kickoff.project.id }} search={{ tab: undefined }}>
                          Open project
                        </Link>
                      </Button>
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">
                      A project can only be created through the approved baseline and required-review path.
                      A feasibility verdict alone does not start a project.
                    </p>
                  )}
                </section>
                {actorId && !kickoff && !conflict && !specificationRefresh && baselines.map((baseline) => {
                  if (baseline.status !== "active") return null;
                  const requirement = linkedRequirements.find(row => row.id === baseline.requirement_id &&
                    row.current_revision === baseline.revision_number);
                  if (!requirement) return null;
                  return (
                    <SalesProjectStart
                      key={JSON.stringify([actorId, baseline.id, requirement.id, requirement.current_revision])}
                      actorId={actorId}
                      baseline={baseline}
                      requirementNumber={requirement.requirement_number}
                      departments={departments}
                    />
                  );
                })}
              </TabsContent>
              <TabsContent value="customer-inputs">
                <section className="border p-3">
                  <h3 className="font-medium">Master Specification</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {conflict ? <span role="alert">Check the Master Specification link. A single matching customer and opportunity is required.</span> : specification
                      ? `${specification.specification_number} · revision ${specification.current_version}`
                      : "No saved specification is linked to this opportunity."}
                  </p>
                  {specification && (
                    <Button
                      type="button"
                      size="sm"
                      className="mt-3"
                      variant="outline"
                      disabled={Boolean(specificationRefresh)}
                      onClick={onViewSpecification}
                    >
                      Open source view
                    </Button>
                  )}
                  {specification && !version.data && (
                    <p role={version.isError ? "alert" : "status"} className="mt-2 text-sm text-muted-foreground">
                      {version.isError ? "Could not load the source revision." : "Loading source revision…"}
                      {version.isError && (
                        <Button type="button" size="sm" variant="link" onClick={() => void version.refetch()}>
                          Retry
                        </Button>
                      )}
                    </p>
                  )}
                  {specificationRefresh && (
                    <div role={specificationRefresh.pending ? "status" : "alert"} className="mt-2 text-sm text-muted-foreground">
                      {specificationRefresh.pending ? "Revision saved. Refreshing Sales records…" : "Revision saved. Waiting for the saved revision to appear in Sales records."}
                      {!specificationRefresh.pending && (
                        <Button type="button" size="sm" variant="link" onClick={() => void saveComplete(specificationRefresh.receipt)}>
                          Retry refresh
                        </Button>
                      )}
                    </div>
                  )}
                  {!conflict && (editingSpecification && (!specification || version.data) ? (
                    <SpecificationEditor requirements={linkedRequirements}
                      actorId={actorId}
                      key={JSON.stringify([actorId, version.data?.id ?? opportunity.id])}
                      opportunity={opportunity}
                      specification={specification}
                      version={version.data ?? null}
                      onSaved={(receipt) => void saveComplete(receipt)}
                    />
                  ) : (
                    <Button
                      type="button"
                      className="mt-3"
                      variant="outline"
                      disabled={Boolean(specificationRefresh || (specification && !version.data))}
                      onClick={() => setEditingSpecification(true)}
                    >
                      {specification ? "Edit as new revision" : "Add Master Specification"}
                    </Button>
                  ))}
                </section>
                {actorId && linkedRequirements.map((requirement) => (
                    <SubmittedRequirementRows key={JSON.stringify([actorId,requirement.id,requirement.current_revision])} actorId={actorId} requirement={requirement} />
                  ))}
                {reviewSource?.submittedAnswerSources?.map(pin=>{
                  const requirement=linkedRequirements.find(row=>row.id===pin.requirementId);
                  return requirement && actorId ? <div key={pin.requirementId+":"+pin.revision}>
                    <p className="text-xs text-muted-foreground">Source used in this Master Specification</p>
                    <SubmittedRequirementRows actorId={actorId} requirement={{...requirement,current_revision:pin.revision}}/>
                  </div> : null;
                })}
                {reviewSource && actorId && version.data && (
                  <SalesBaselineReview
                    key={version.data.id}
                    actorId={actorId}
                    versionId={version.data.id}
                  />
                )}
                {actorId && linkedRequirements.length > 0 && (
                  <SalesCommercialAuthorization
                    key={`${actorId}:${opportunity.id}`}
                    actorId={actorId}
                    requirements={linkedRequirements}
                  />
                )}
                {reviewSource && actorId && version.data && linkedRequirements.length > 0 && (
                  <SalesBaselineLock
                    key={`${actorId}:${version.data.id}`}
                    actorId={actorId}
                    opportunityId={opportunity.id}
                    versionId={version.data.id}
                    requirements={linkedRequirements}
                  />
                )}
                {reviewSource && specification && (
                  <>
                  {sourceEnquiry?.id === opportunity.enquiry_id && <EnquiryComparison sourceEnquiry={sourceEnquiry}
                    onOpenSourceEnquiry={onOpenSourceEnquiry} rows={reviewSource.guidedParameters} />}
                  <CustomerBaselineDrafts
                    reference={`${specification.specification_number} · revision ${specification.current_version}`}
                    source={reviewSource}
                  /></>
                )}
              </TabsContent>
              <TabsContent value="feasibility" className="min-w-0">
                <SharedFeasibilityAnalysis
                  key={JSON.stringify([opportunity.id, actorId, reviewSource ? version.data?.id : null])}
                  specification={specification}
                  specificationData={reviewSource ? version.data?.specification_data : undefined}
                  sourceLoading={version.isLoading}
                  sourceError={version.isError || Boolean(specificationRefresh)}
                  reviews={currentLinkedReviews}
                  unverifiedReviewCount={linkedReviews.length - currentLinkedReviews.length}
                  departments={departments}
                  employees={employees}
                  onOpenSource={() => setActiveTab("customer-inputs")}
                  allowExample={allowExample}
                  requirementChecks={reviewSource && actorId && version.data && linkedRequirements.length > 0 ? (
                    <SalesBaselineLock readOnly actorId={actorId} opportunityId={opportunity.id}
                      versionId={version.data.id} requirements={linkedRequirements} />
                  ) : null}
                  internalDetails={
                    <>
                      {actorId && version.data?.id && reviewSource && <FeasibilitySchedulePreview actorId={actorId} opportunityId={opportunity.id} revisionId={version.data.id} />}
                      <section className="mt-5 rounded-lg border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="font-medium">Assigned reviews</h3>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setHandoverOpen(true)}
                          >
                            Prepare feasibility handover
                          </Button>
                        </div>
                        {linkedRequirements.length === 0 ? (
                          <div className="mt-3 space-y-2">
                            <p className="text-sm text-muted-foreground">
                              Not sent for feasibility; no assigned team.
                            </p>
                            <Button
                              disabled
                              type="button"
                              title={salesFeasibilityHandoverAvailability.reason}
                            >
                              Send for feasibility
                            </Button>
                            <p className="text-xs text-muted-foreground">
                              {salesFeasibilityHandoverAvailability.detail}
                            </p>
                          </div>
                        ) : (
                          linkedReviews.map((review) => {
                            const reviewer = employees.find(
                              (employee) => employee.user_id === review.reviewer_user_id,
                            );
                            return (
                              <div
                                key={review.id}
                                className="mt-3 grid gap-2 border-l-2 border-primary/30 pl-3 sm:grid-cols-2"
                              >
                                <WorkspaceField
                                  label="Department"
                                  value={
                                    review.department?.name ??
                                    departments.find(
                                      (department) => department.id === review.department_id,
                                    )?.name
                                  }
                                />
                                <WorkspaceField
                                  label="Assigned person"
                                  value={
                                    reviewer?.display_name ??
                                    reviewer?.official_email ??
                                    "Not assigned"
                                  }
                                />
                                <WorkspaceField
                                  label="Reviewer status"
                                  value={label(review.status)}
                                />
                                <WorkspaceField
                                  label="Requirement revision"
                                  value={revisionOf(review) === "unverified"
                                    ? "Revision unverified"
                                    : `Revision ${review.source_revision_number} · ${revisionOf(review) === "current" ? "Current" : "Other revision"}`}
                                />
                                <WorkspaceField label="Master Specification revision"
                                  value={review.master_specification_version_number ? String(review.master_specification_version_number) : "Unverified"} />
                                <WorkspaceField label="Assumptions" value={review.assumptions} />
                                <WorkspaceField label="Risks" value={review.risks}
                                />
                              </div>
                            );
                          })
                        )}
                      </section>
                      <section className="mt-4 border p-3">
                        <h3 className="font-medium">Review status</h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {feasibilityProvenance.available
                            ? "Immutable feasibility source pins are available for read-only planning."
                            : (feasibilityProvenance.error ??
                              "Immutable feasibility source pins are not available.")}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Reviewer decisions are displayed only from linked review records. Baseline
                          approval and project start remain separate controlled steps.
                        </p>
                      </section>
                    </>
                  }
                />
              </TabsContent>
              <TabsContent value="history">
                <section className="border p-3">
                  <h3 className="font-medium">Source and history</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <WorkspaceField label="Opportunity" value={opportunity.opportunity_number} />
                    <WorkspaceField
                      label="Master Specification"
                      value={
                        specification
                          ? `${specification.specification_number} · rev ${specification.current_version}`
                          : conflict ? "Check specification link" : "Not linked"
                      }
                    />
                  </div>
                </section>
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
      <FeasibilityHandoverDialog
        key={JSON.stringify([actorId, opportunity?.id])}
        actorId={actorId}
        opportunity={opportunity}
        version={reviewSource && version.data ? version.data : null}
        open={handoverOpen}
        onOpenChange={setHandoverOpen}
        departments={departments}
        employees={employees}
      />
    </>
  );
}

async function loadSubmittedRevision(requirement:CustomerRequirement, number:number) {
      const { data, error } = await supabase.from("customer_requirement_revisions")
        .select("requirement_data").eq("requirement_id", requirement.id)
        .eq("revision_number", number).maybeSingle();
      if (error) throw error;
      const payload = data?.requirement_data;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("Submitted revision unavailable");
      }
      const source = payload.source;
      let masterRevision: number | undefined;
      if (source !== undefined) {
        if (!source || typeof source !== "object" || Array.isArray(source) ||
            source.opportunity_id !== requirement.opportunity_id || source.customer_id !== requirement.customer_id ||
            typeof source.master_specification_version_id !== "string" || !source.master_specification_version_id ||
            typeof source.master_specification_version_number !== "number" ||
            !Number.isSafeInteger(source.master_specification_version_number) || source.master_specification_version_number < 1) {
          throw new Error("Sales handoff source mismatch");
        }
        masterRevision = source.master_specification_version_number;
      }
      const description = masterRevision ? payload.summary ?? undefined : payload.description;
      if (description !== undefined && typeof description !== "string") {
        throw new Error("Invalid submitted description");
      }
      const rows = masterSpecificationDraftSchema.shape.guidedParameters.parse(payload.guidedParameters) ?? [];
      if (new Set(rows.map(row => row.id)).size !== rows.length || (!masterRevision && !description?.trim() && !rows.length)) {
        throw new Error("Submitted revision incomplete");
      }
      const intake = payload.intakePolicy === undefined ? null : submittedIntakePolicy.parse(payload.intakePolicy);
      return {description,rows,masterRevision,intake};
  };

function SubmittedRequirementRows({ actorId, requirement }: {
  actorId: string;
  requirement: CustomerRequirement;
}) {
  const [open, setOpen] = useState(false);
  const [compare,setCompare]=useState(false);
  const [search,setSearch]=useState("");
  const key = ["sales-client-requirement-rows",actorId,requirement.customer_id,requirement.opportunity_id,requirement.id];
  const number = requirement.current_revision;
  const revision = useQuery({queryKey:[...key,number],enabled:open,queryFn:()=>loadSubmittedRevision(requirement,number)});
  const previous = useQuery({queryKey:[...key,number-1],enabled:open && compare && number>1 && revision.isSuccess,queryFn:()=>loadSubmittedRevision(requirement,number-1)});
  const matches = (row:{id:string;question?:string;unit?:string;value:string}) =>
    [row.id,row.question,row.unit,row.value].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const filtered = revision.data?.rows.filter(matches) ?? [];
  return (
    <details className="rounded-md border p-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">
        {requirement.requirement_number} · {requirement.title} · Rev {requirement.current_revision}
      </summary>
      {open && revision.isPending && <p role="status">Loading submitted parameters…</p>}
      {open && revision.isError && (
        <p role="alert">Submitted parameters could not be loaded.{" "}
          <Button variant="link" onClick={() => void revision.refetch()}>Retry</Button>
        </p>
      )}
      {open && revision.isSuccess && <div className="mt-2 space-y-2 text-sm">
        {requirement.customer_reference && <p>Customer reference · {requirement.customer_reference}</p>}
        {revision.data.intake && <p>Intake revision {revision.data.intake.revision} · Groups {revision.data.intake.groups.join(", ")}</p>}
        {number>1 && <Button type="button" variant="outline" size="sm" aria-expanded={compare} onClick={()=>setCompare(!compare)}>
          {compare?"Hide comparison":"Compare with revision "+(number-1)}
        </Button>}
        {compare && previous.isPending && <p role="status">Loading previous revision…</p>}
        {compare && previous.isError && <p role="alert">Previous revision unavailable.
          <Button variant="link" onClick={()=>void previous.refetch()}>Retry comparison</Button></p>}
        {compare && previous.isSuccess && <SubmittedChanges before={previous.data} after={revision.data}/>}
        {revision.data.rows.length>0 && <>
          <Input value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search submitted parameters" placeholder="Search ID, question, unit or answer"/>
          <p>{filtered.length} of {revision.data.rows.length} submitted parameters</p>
        </>}
      </div>}
      {open && revision.isSuccess && revision.data.masterRevision && (
        <p className="mt-3 text-sm font-medium">Sales handoff · Master Specification rev {revision.data.masterRevision}</p>
      )}
      {open && revision.isSuccess && revision.data.description && (
        <div className="mt-3 text-sm">
          <p className="font-medium">{revision.data.masterRevision ? "Sales summary" : "Customer description"}</p>
          <p className="whitespace-pre-wrap break-words">{revision.data.description}</p>
        </div>
      )}
      {open && revision.isSuccess && (revision.data.rows.length > 0 ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {filtered.map((row, index) => (
            <div key={row.id + "-" + index} className="contents">
              <dt className="font-medium"><RevisionParameterLabel row={row} /></dt>
              <dd className="whitespace-pre-wrap break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="mt-2 text-sm text-muted-foreground">No guided parameters are available for this revision.</p>)}
    </details>
  );
}

type SubmittedSnapshot = {
  rows: Array<{id:string;value:string;question?:string;unit?:string}>;
  description?: string;
  intake: {revision:number;groups:number[]} | null;
  masterRevision?:number;
};
function SubmittedChanges({before,after}:{before:SubmittedSnapshot;after:SubmittedSnapshot}) {
  const old = new Map(before.rows.map(row=>[row.id,row]));
  const current = new Map(after.rows.map(row=>[row.id,row]));
  const changed = [...new Set([...old.keys(),...current.keys()])].filter(id=>{
    const a=old.get(id), b=current.get(id);
    return !a || !b || a.value!==b.value || a.unit!==b.unit || a.question!==b.question;
  });
  const origin = (snapshot:SubmittedSnapshot) => snapshot.masterRevision
    ? "Master Specification rev "+snapshot.masterRevision
    : snapshot.intake ? "Intake rev "+snapshot.intake.revision+" · Groups "+snapshot.intake.groups.join(", ") : "Intake revision not recorded";
  return <section aria-label="Submitted revision comparison" className="max-h-80 space-y-2 overflow-y-auto rounded-md border p-3">
    {origin(before)!==origin(after) && <p>Source · {origin(before)} → {origin(after)}</p>}
    {before.description!==after.description && <p className="whitespace-pre-wrap break-words">Previous notes · {before.description || "None"}</p>}
    <h4 className="font-medium">Parameter differences ({changed.length})</h4>
    {changed.map(id=>{
      const a=old.get(id), b=current.get(id);
      return <div key={id} className="break-words border-t pt-2">
        <strong>{id} · {!a?"Added":!b?"Removed":"Changed"}</strong>
        {[a,b].map((row,index)=>row && <p key={index} className="whitespace-pre-wrap">
          {index?"Current":"Previous"} · {row.question ?? "Question not recorded"} · {row.value} · {row.unit ?? "Unit not recorded"}
        </p>)}
        {a && b && a.unit!==b.unit && <p className="text-destructive">Unit changed. No conversion applied.</p>}
      </div>;
    })}
  </section>;
}
