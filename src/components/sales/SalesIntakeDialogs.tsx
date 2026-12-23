import { salesSpecificationLink } from "@/lib/sales-specification-link";
import { salesOverviewQueryKey } from "@/lib/sales-overview-query";
import type { SalesOpportunity, MasterSpecificationSummary } from "@/lib/sales";
import { verifySavedProposal, type ProposalCheck } from "@/lib/verify-saved-proposal";
import { snapshotParameters } from "@/lib/snapshot-parameters";
import { readbackWarning } from "@/lib/specification-readback";
import { getStoredTestSession } from "@/lib/demo-auth";
import { originalIntake } from "@/lib/intake-policy";
import { saveDemoProposal, saveDemoEnquiry } from "@/lib/demo-enquiries";
import { useIntakePolicy } from "./useIntakePolicy";
import { EnquiryRequirements, ParameterLabel } from "./EnquiryRequirements";
import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createSalesEnquiry, createSalesOpportunity } from "@/lib/sales.functions";
import { saveMasterSpecification } from "@/lib/master-specifications.functions";
import { MASTER_SPECIFICATION_TBC, masterSpecificationDraftSchema } from "@/lib/master-specification";
import type { SalesContact, SalesCustomer, SalesEnquiry } from "@/lib/sales";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CreateCustomerDialog } from "@/components/sales/CreateCustomerDialog";
import { GuidedRequirementWizardDialog } from "@/components/sales/GuidedRequirementWizardDialog";
import { invalidGuidedSelection, reviewedSummary, readEnquiryGuidedParameters, type GuidedMasterSpecFields } from "@/lib/guided-requirement-bridge";

const NONE = "none";
const refresh = (queryClient: ReturnType<typeof useQueryClient>) => queryClient.invalidateQueries({ queryKey: ["sales_overview"] });

export function EnquiryDialog({ demoActor, open, onOpenChange, customers, contacts, employees, onSaved, policy, policyUnavailable, retryPolicy }: { demoActor?: string; retryPolicy?: React.ReactNode; policy?: { revision: number; groups: number[] }; policyUnavailable?: boolean; open: boolean; onOpenChange: (open: boolean) => void; customers: SalesCustomer[]; contacts: SalesContact[]; employees: Array<{ user_id: string; display_name: string | null; official_email: string | null }>; onSaved?: (id: string) => void }) {
  const create = useServerFn(createSalesEnquiry);
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState(NONE);
  const [contactId, setContactId] = useState(NONE);
  const [source, setSource] = useState<"manual" | "website" | "email" | "gmail" | "referral" | "existing_customer" | "marketing" | "other">("manual");
  const [priority, setPriority] = useState<"low" | "medium" | "high" | "urgent">("medium");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [summaryPreview, setSummaryPreview] = useState("");
  const enquiryForm = useRef<HTMLFormElement>(null);
  const appliedEnquiryDraft = useRef<{ field: HTMLTextAreaElement; text: string } | null>(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const contactsForCustomer = useMemo(() => contacts.filter((contact) => customerId === NONE
    ? customers.some(customer => customer.id === contact.customer_id)
    : contact.customer_id === customerId), [contacts, customers, customerId]);

  function reviewEnquiryValue(id: string, value: string) {
    const field = enquiryForm.current?.elements.namedItem("requirementSummary");
    if (!(field instanceof HTMLTextAreaElement) || /[\r\n]/.test(value)) return;
    const rows = readEnquiryGuidedParameters(field.value);
    if (!rows.some(row => row.id === id)) return;
    const line = new RegExp("^" + id + ": .*$", "m");
    const updated = field.value.replace(line, () => id + ": " + (value.trim() || "To be confirmed"));
    if (updated.length > field.maxLength) {
      toast.error("The enquiry summary is too long. Shorten the value before saving.");
      return;
    }
    field.value = updated;
    appliedEnquiryDraft.current = null;
    setSummaryPreview(updated);
  }

  function readEnquirySelections() {
    const field = enquiryForm.current?.elements.namedItem("requirementSummary");
    if (!(field instanceof HTMLTextAreaElement)) return [];
    return readEnquiryGuidedParameters(field.value).map((row) => ({ ...row, included: true }));
  }

  function clearEnquirySelections(ids: string[]) {
    const field = enquiryForm.current?.elements.namedItem("requirementSummary");
    const rows = readEnquirySelections();
    if (!(field instanceof HTMLTextAreaElement) || !rows.length || rows.length !== ids.length ||
        rows.some((row, index) => row.id !== ids[index]) ||
        field.value.match(/^Selected Master Parameters \(\d+\):/gm)?.length !== 1) {
      return "The enquiry parameter list changed. Reopen the wizard before removing it.";
    }
    field.value = field.value.replace(/^Selected Master Parameters \(\d+\):(?:\nINT-\d{4}: .+)+/m, "").trim();
    setSummaryPreview(field.value);
    appliedEnquiryDraft.current = null;
    toast.success("Parameters removed from this draft. Review the summary before saving.");
  }

  function applyEnquiryDraft(fields: GuidedMasterSpecFields) {
    const form = enquiryForm.current;
    if (!form) return;
    const summary = form.elements.namedItem("requirementSummary");
    const application = form.elements.namedItem("application");
    const guidedSummary = fields.requirementSummary.trim();
    const parsed = readEnquiryGuidedParameters(guidedSummary);
    if (fields.selectedParameters.some(({ id, value }, i) =>
      parsed[i]?.id !== id || parsed[i]?.value !== value
    )) {
      return "The enquiry summary is too long or contains unsupported rows. Shorten the selection before applying it.";
    }
    if (summary instanceof HTMLTextAreaElement && guidedSummary && summary.value.trim() !== guidedSummary) {
      const previous = appliedEnquiryDraft.current;
      const current = summary.value;
      const header = /^Selected Master Parameters \(\d+\):/m;
      let combined: string;
      if (!header.test(current) && previous?.field === summary && current.endsWith(previous.text)) {
        combined = current.slice(0, -previous.text.length) + guidedSummary;
      } else if (header.test(current)) {
        // Preserve manual prose around an edited block, including any additional details.
        const rows = readEnquiryGuidedParameters(current);
        const nextRows = readEnquiryGuidedParameters(guidedSummary);
        if (!rows.length || !nextRows.length) {
          return "Review the selected parameter list in the enquiry summary before replacing it.";
        }
        const block = /^Selected Master Parameters \(\d+\):(?:\nINT-\d{4}: .+)+/m;
        const replacement = guidedSummary.match(block)?.[0];
        if (!replacement) return "Check the wizard parameter list and try again.";
        combined = current.replace(block, () => replacement);
      } else {
        combined = [current.trim(), guidedSummary].filter(Boolean).join("\n\n");
      }
      if (combined.length > summary.maxLength) {
        return "The enquiry summary is too long. Select fewer requirements and send again, or shorten the enquiry summary.";
      }
      summary.value = combined;
      setSummaryPreview(combined);
      appliedEnquiryDraft.current = !header.test(combined) && combined.endsWith(guidedSummary) ? { field: summary, text: guidedSummary } : null;
    }
    if (application instanceof HTMLInputElement && !application.value.trim() &&
      fields.industryApplication.length <= application.maxLength) {
      application.value = fields.industryApplication;
    }
    toast.success("Enquiry draft updated. Review the summary before saving.");
  }

  async function reopenSavedEnquiry(id: string) {
    try {
      await queryClient.invalidateQueries({ queryKey: ["sales_overview"] }, { throwOnError: true });
    } catch {
      toast.error("Enquiry saved, but Sales records could not be refreshed.", {
        duration: Infinity,
        action: { label: "Retry refresh", onClick: () => void reopenSavedEnquiry(id) },
      });
      return;
    }
    onSaved?.(id);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitLock.current || isSubmitting) return;
    const form = new FormData(event.currentTarget);
    let requirementSummary = String(form.get("requirementSummary") ?? "").trim();
    const rows = readEnquiryGuidedParameters(requirementSummary);
    // Keyboard submission can occur before the currently edited row loses focus.
    for (const row of rows) {
      const value = String(form.get("review-" + row.id) ?? row.value).trim();
      if (!value || /[\r\n]/.test(value) || value.length > 2000) {
        return toast.error("Enter a single-line value for " + row.id + " before saving.");
      }
      requirementSummary = requirementSummary.replace(
        new RegExp("^" + row.id + ": .*$", "m"), () => row.id + ": " + value,
      );
    }
    if (requirementSummary.length > 4000) return toast.error("The enquiry summary is too long. Shorten the selected values before saving.");
    if (invalidGuidedSelection(requirementSummary)) {
      return toast.error("Check the selected parameter count and IDs. Keep one list with one value per ID. Put notes under Additional Guided Details: after a blank line.");
    }
    if (requirementSummary.length < 3) return toast.error("Add a concise requirement summary.");
    submitLock.current = true; setIsSubmitting(true); try {
      const session = getStoredTestSession();
      if (session || demoActor) {
        if (!demoActor || session?.user.id !== demoActor) throw new Error("Session changed. Reopen Sales.");
        const now = new Date().toISOString();
        const id = saveDemoEnquiry(demoActor, {
          contact_id: contactId === NONE ? null : contactId, requirement_summary: requirementSummary, source, priority, status: "draft",
          customer: customers.find(item => item.id === customerId) ?? null,
          enquiry_date: String(form.get("enquiryDate")), application: blank(form, "application"),
          product_type: blank(form, "productFamily"), estimated_volume: blank(form, "estimatedVolume"),
          expected_timeline: blank(form, "expectedTimeline"), next_action: blank(form, "nextAction"),
          next_action_date: blank(form, "nextActionDate"), created_at: now, updated_at: now, notes: null,
        });
        toast.success("Demo enquiry saved in this tab.");
        onOpenChange(false);
        await reopenSavedEnquiry(id);
        return;
      }
      const saved = await create({ data: { enquiryNumber: null, customerId: customerId === NONE ? null : customerId, contactId: contactId === NONE ? null : contactId, source, enquiryDate: String(form.get("enquiryDate")), requirementSummary, application: blank(form, "application"), productType: blank(form, "productFamily"), estimatedVolume: blank(form, "estimatedVolume"), expectedTimeline: blank(form, "expectedTimeline"), priority, salesOwnerUserId: null, nextAction: blank(form, "nextAction"), nextActionDate: blank(form, "nextActionDate") } });
      const issues = [
        saved.summaryConfirmed === false && "Check the saved requirements against the original summary.",
        saved.activityConfirmed === false && "Ask a Sales lead to reconcile the activity log.",
      ].filter(Boolean);
      if (issues.length) {
        toast.warning("Enquiry saved · " + (saved.enquiryNumber || saved.id), {
          description: issues.join(" ") + " Do not submit again.",
          duration: Infinity,
          closeButton: true,
        });
      } else {
        toast.success("Enquiry created");
      }
      onOpenChange(false);
      await reopenSavedEnquiry(saved.id);
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not create enquiry."); } finally { submitLock.current = false; setIsSubmitting(false); }
  }

  return <><Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>New enquiry</DialogTitle><Button type="button" variant="outline" size="sm" disabled={isSubmitting || policyUnavailable} onClick={() => setWizardOpen(true)}>Guided Requirement Wizard</Button>{policyUnavailable && <p role="status">Waiting for intake settings. Manual entry remains available.{retryPolicy}</p>}<DialogDescription>{demoActor && <strong>Demo only. Use sample details. Refresh or sign out to clear drafts. </strong>}Capture an initial customer need. This saves an enquiry only; review dispatch and project conversion stay separate.</DialogDescription></DialogHeader><form ref={enquiryForm} className="space-y-4" onSubmit={(event) => void submit(event)}><div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><FieldSelect label="Customer" value={customerId} onValueChange={(value) => { setCustomerId(value); setContactId(NONE); }} options={[{ value: NONE, label: "Unknown / not linked yet" }, ...customers.map((customer) => ({ value: customer.id, label: `${customer.customer_code} · ${customer.legal_name}` }))]} /></div><Button type="button" variant="outline" disabled={!!demoActor} onClick={() => setCustomerOpen(true)}>Add new customer</Button></div><FieldSelect label="Contact" value={contactId} onValueChange={(id) => {
      const selected = contactsForCustomer.find(contact => contact.id === id);
      if (selected && customerId === NONE) setCustomerId(selected.customer_id);
      setContactId(id);
    }} options={[{ value: NONE, label: "Unknown / not linked yet" }, ...contactsForCustomer.map((contact) => ({ value: contact.id, label: customerId === NONE ? contact.full_name + " · " + customers.find(item => item.id === contact.customer_id)?.customer_code : contact.full_name }))]} /><div className="grid gap-3 sm:grid-cols-3"><FieldSelect label="Source" value={source} onValueChange={(value) => setSource(value as typeof source)} options={["manual", "website", "email", "gmail", "referral", "existing_customer", "marketing", "other"].map((value) => ({ value, label: value.replaceAll("_", " ") }))} /><FieldSelect label="Priority" value={priority} onValueChange={(value) => setPriority(value as typeof priority)} options={["low", "medium", "high", "urgent"].map((value) => ({ value, label: value }))} /><div><Label>Enquiry date</Label><Input name="enquiryDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div></div><div><Label>Requirement summary</Label><Textarea name="requirementSummary" onChange={event => setSummaryPreview(event.target.value)} maxLength={4000} required placeholder="What is being requested? Use Unknown or To be confirmed where details are not available." /></div>{readEnquiryGuidedParameters(summaryPreview).length > 0 && <details open className="rounded-md border p-3"><summary className="cursor-pointer font-medium">Review selected parameters</summary><EnquiryRequirements summary={summaryPreview} /><div className="mt-3 space-y-2"><p className="text-sm text-muted-foreground">Review each question and edit its selected value before saving.</p><table className="w-full table-fixed text-left text-sm"><thead><tr><th scope="col" className="w-1/2">Parameter</th><th scope="col">Selected value</th></tr></thead><tbody>{readEnquiryGuidedParameters(summaryPreview).map(row => <tr key={row.id} className="border-t align-top"><th scope="row" className="py-2 pr-2 font-medium"><ParameterLabel id={row.id} /></th><td className="py-2"><Input name={"review-" + row.id} aria-label={"Review " + row.id} key={row.id + ":" + row.value} defaultValue={row.value} maxLength={2000} onBlur={event => reviewEnquiryValue(row.id, event.target.value)} /></td></tr>)}</tbody></table></div></details>}<div className="grid gap-3 sm:grid-cols-2"><div><Label>Industry / application</Label><Input name="application" maxLength={240} placeholder="Unknown / To be confirmed" /></div><div><Label>Product family</Label><Input name="productFamily" maxLength={240} placeholder="Distinct from delivery project type" /></div><div><Label>Estimated volume</Label><Input name="estimatedVolume" maxLength={240} placeholder="Unknown / To be confirmed" /></div><div><Label>Expected timeline</Label><Input name="expectedTimeline" maxLength={240} placeholder="Unknown / To be confirmed" /></div></div><div><Label>Next action</Label><Input name="nextAction" maxLength={1000} placeholder="Optional" /></div><div><Label>Next action date</Label><Input name="nextActionDate" type="date" /></div><div className="border p-3 text-sm text-muted-foreground">Save this enquiry, link a customer and create a proposed project. Department review uses the saved specification revision.</div><DialogFooter><Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Saving…" : demoActor ? "Save demo draft" : "Save draft"}</Button></DialogFooter></form></DialogContent></Dialog><CreateCustomerDialog open={customerOpen} onOpenChange={setCustomerOpen} employees={employees} onCreated={(customer) => { setCustomerId(customer.id); setContactId(NONE); }} /><GuidedRequirementWizardDialog policy={policy} open={open && wizardOpen} onOpenChange={setWizardOpen} readSelections={readEnquirySelections} onClearSelections={clearEnquirySelections} onApplyDraft={applyEnquiryDraft} /></>;
}

function enquiryDraftFields(enquiry?: SalesEnquiry | null): Record<string, string> {
  return {
    requirementSummary: enquiry?.requirement_summary ?? "",
    application: enquiry?.application ?? "",
    productFamily: enquiry?.product_type ?? "",
    estimatedVolume: enquiry?.estimated_volume ?? "",
    targetTimeline: enquiry?.expected_timeline ?? "",
  };
}

export function OpportunityDialog({ actor, onVerified, onDemoSaved, open, onOpenChange, customers, contacts, enquiries, sourceEnquiry }: { actor?: string; open: boolean; onOpenChange: (open: boolean) => void; customers: SalesCustomer[]; contacts: SalesContact[]; enquiries: SalesEnquiry[]; sourceEnquiry?: SalesEnquiry | null; onVerified?: (item: SalesOpportunity) => void; onDemoSaved?: (item: import("@/lib/sales").SalesOpportunity) => void }) {
  const demo = actor?.startsWith("user-");
  const settings = useIntakePolicy(actor, open && !demo);
  const intake = demo ? { ...settings, policy: originalIntake } : settings;
  const create = useServerFn(createSalesOpportunity);
  const saveSpecification = useServerFn(saveMasterSpecification);
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState(sourceEnquiry?.customer?.id ?? ""); const [chosenContact, setContactId] = useState<string | null>(null); const [enquiryId, setEnquiryId] = useState(sourceEnquiry?.customer?.id ? sourceEnquiry.id : NONE); const [priority, setPriority] = useState<"low" | "medium" | "high" | "urgent">("medium"); const [ndaRequired, setNdaRequired] = useState(false); const [workstreams, setWorkstreams] = useState<string[]>(["HARDWARE"]); const [isSubmitting, setIsSubmitting] = useState(false); const [knownOpportunity, setKnownOpportunity] = useState<{ id: string; number: string | null } | null>(null); const [completedSave, setCompletedSave] = useState<ProposalCheck & { opportunityNumber: string | null; warning: string | null } | null>(null); const [refreshError, setRefreshError] = useState<string | null>(null); const [isRefreshing, setIsRefreshing] = useState(false); const [recoveryDismissalError, setRecoveryDismissalError] = useState(false); const [wizardOpen, setWizardOpen] = useState(false); const proposalForm = useRef<HTMLFormElement>(null); const [wizardParameters, setWizardParameters] = useState<GuidedMasterSpecFields["selectedParameters"]>([]); const [moreOptionsOpen, setMoreOptionsOpen] = useState(false); const submitLock = useRef(false);


  const linkedEnquiry = enquiries.find((item) => item.id === enquiryId && item.customer?.id === customerId);
  const sourceContact = linkedEnquiry?.contact_id;
  const contactsForCustomer = contacts.filter(contact => contact.is_active &&
    contact.customer_id === customerId && (!sourceContact || contact.id === sourceContact));
  const preferredContact = chosenContact ?? sourceContact;
  const contactId = contactsForCustomer.find(contact => contact.id === preferredContact)?.id ?? NONE;
  const enquiryParameters = readEnquiryGuidedParameters(linkedEnquiry?.requirement_summary ?? "");
  const selectionsById = new Map([...enquiryParameters, ...wizardParameters].map((row) => [row.id, row]));
  const selectedParameters = [...selectionsById.values()];

  const autoFilledFields = useRef<Record<string, string>>(enquiryDraftFields(sourceEnquiry));

  const guidedValues = useRef<Record<string, string>>({});
  const guidedStreams = useRef<string[]>([]);

  function clearGuidedInputs() {
    for (const [name, value] of Object.entries(guidedValues.current)) {
      const field = proposalForm.current?.elements.namedItem(name);
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value === value) {
        field.value = "";
      }
    }
    guidedValues.current = {};
    const added = guidedStreams.current;
    setWorkstreams((current) => current.filter((stream) => !added.includes(stream)));
    guidedStreams.current = [];
    setWizardParameters([]);
  }

  function selectSourceEnquiry(id: string) {
    if (id !== enquiryId) clearGuidedInputs();
    const enquiry = enquiries.find((item) => item.id === id);
    const nextFields = enquiryDraftFields(enquiry);
    for (const [name, value] of Object.entries(nextFields)) {
      const field = proposalForm.current?.elements.namedItem(name);
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        (!field.value.trim() || field.value === autoFilledFields.current[name]) &&
        value.length <= field.maxLength) {
        field.value = value;
        autoFilledFields.current[name] = value;
      }
    }
    if (enquiry?.customer?.id && !customerId) setCustomerId(enquiry.customer.id);
    if (id !== enquiryId) setContactId(null);
    setEnquiryId(id);
  }

  function readSelections() {
    if (!proposalForm.current) return [];
    const form = new FormData(proposalForm.current);
    return selectedParameters.map(({ id, value }) => ({
      id,
      value: String(form.get("guided-" + id) ?? value),
      included: form.has("include-" + id),
    }));
  }

  function reconcileSelections(ids: string[], next: GuidedMasterSpecFields["selectedParameters"]) {
    const form = proposalForm.current;
    const current = readSelections();
    const active = current.filter(row => row.included);
    if (!form || !Array.isArray(ids) || ids.length !== active.length ||
        active.some((row, i) => row.id !== ids[i])) {
      return "The proposal selection changed. Reopen the wizard to review the current rows.";
    }
    const incoming = new Map(next.map(row => [row.id, row.value]));
    for (const row of current) {
      const checkbox = form.elements.namedItem("include-" + row.id);
      const input = form.elements.namedItem("guided-" + row.id);
      if (checkbox instanceof HTMLInputElement) checkbox.checked = incoming.has(row.id);
      if (input instanceof HTMLTextAreaElement && incoming.has(row.id)) input.value = incoming.get(row.id)!;
    }
    // Keep excluded rows editable and retain the values that Sales reviewed.
    const merged = new Map(current.map(({ id, value }) => [id, { id, value }]));
    for (const row of next) merged.set(row.id, row);
    setWizardParameters([...merged.values()]);
  }

  function applyGuidedDraft(fields: GuidedMasterSpecFields, restored?: string[]) {
    const form = proposalForm.current;
    if (!form) return;
    if (restored !== undefined) {
      const error = reconcileSelections(restored, fields.selectedParameters);
      if (error) return error;
    }
    const values = { ...fields, application: fields.industryApplication };
    for (const [name, value] of Object.entries(values)) {
      if (typeof value !== "string" || !value.trim()) continue;
      const field = form.elements.namedItem(name);
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && !field.value.trim()) {
        field.value = value;
        guidedValues.current[name] = field.value;
      }
    }
    if (fields.workstreams.length > 0) {
      guidedStreams.current.push(...fields.workstreams.filter((stream) => !workstreams.includes(stream)));
      setWorkstreams((current) => [...new Set([...current, ...fields.workstreams])]);
    }
    if (restored === undefined) {
      for (const row of fields.selectedParameters) {
        const input = form.elements.namedItem("guided-" + row.id);
        if (input instanceof HTMLTextAreaElement) input.value = row.value;
      }
      setWizardParameters(fields.selectedParameters);
    }
    setMoreOptionsOpen(true);
    toast.success("Guided draft applied to empty fields. Review before saving.");
  }

  function resetCompletedDraft() {
    guidedValues.current = {};
    guidedStreams.current = [];
    setCustomerId(""); setContactId(NONE); setEnquiryId(NONE); setPriority("medium"); setNdaRequired(false); setWorkstreams(["HARDWARE"]); setCompletedSave(null); setRefreshError(null); setMoreOptionsOpen(false); setWizardParameters([]);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && (submitLock.current || isRefreshing)) return;
    if (!nextOpen && knownOpportunity) {
      setRecoveryDismissalError(true);
      return;
    }
    if (!nextOpen) {
      setWizardOpen(false);
      resetCompletedDraft();
    }
    onOpenChange(nextOpen);
  }

  function openVerifiedProposal(saved: ProposalCheck) {
    if (!onVerified) return;
    const overview = queryClient.getQueryData<{
      opportunities: SalesOpportunity[]; masterSpecifications: MasterSpecificationSummary[];
    }>(salesOverviewQueryKey(actor ?? null));
    const item = overview?.opportunities.find(row => row.id === saved.opportunityId);
    const spec = salesSpecificationLink(item, overview?.masterSpecifications).specification;
    if (!actor || !item || item.customer?.id !== saved.customerId ||
        (item.enquiry_id ?? NONE) !== enquiryId || !spec || spec.id !== saved.specificationId ||
        spec.customer_id !== saved.customerId || spec.current_version !== saved.versionNumber) {
      throw new Error("The saved proposal and specification revision are not both visible in this Sales view. Refresh without submitting again.");
    }
    onVerified(item);
  }

  async function recheckProposal() {
    if (!completedSave?.warning || isRefreshing || getStoredTestSession()) return;
    setIsRefreshing(true);
    try {
      const readback = await verifySavedProposal(completedSave);
      const warning = readbackWarning({ ...completedSave, readback });
      setCompletedSave({ ...completedSave, warning });
      if (!warning) await refreshSalesOverview(true);
    } catch {
      toast.error("Verification unavailable. Keep this draft open and try again.");
    } finally {
      setIsRefreshing(false);
    }
  }

  async function refreshSalesOverview(closeAfterRefresh: boolean) {
    setIsRefreshing(true); setRefreshError(null);
    try {
      await queryClient.invalidateQueries({queryKey:["sales_overview"]}, {throwOnError:true});
      if (closeAfterRefresh && completedSave) openVerifiedProposal(completedSave);
      toast.success(closeAfterRefresh ? "Sales list refreshed." : "Sales data refresh requested. Reconcile the saved opportunity before creating another proposal.");
      if (closeAfterRefresh) {
        resetCompletedDraft();
        onOpenChange(false);
      }
    } catch (cause) {
      setRefreshError(cause instanceof Error ? cause.message : "The sales list could not be refreshed.");
    } finally { setIsRefreshing(false); }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitLock.current || isSubmitting || knownOpportunity || completedSave) return; const form = new FormData(event.currentTarget); const name = String(form.get("name") ?? "").trim();
    if (invalidGuidedSelection(linkedEnquiry?.requirement_summary ?? "")) {
      return toast.error("The linked enquiry has an incomplete parameter list. Review the source enquiry before creating a proposal.");
    }
    if (enquiryId !== NONE && !linkedEnquiry) return toast.error("Check the source enquiry and customer before saving.");
    if (!customerId) return toast.error("Select a customer."); if (name.length < 3) return toast.error("Enter a proposed project name.");
    submitLock.current = true; setIsSubmitting(true); try {
      const missing = selectedParameters.find(({ id }) =>
        form.has("include-" + id) && !blank(form, "guided-" + id)
      );
      if (missing) return toast.error("Enter a value for " + missing.id + " or uncheck it to exclude the requirement.");
      const reviewedParameters = selectedParameters.flatMap(({ id }) => {
        const value = blank(form, "guided-" + id);
        return value && form.has("include-" + id) ? [{ id, value }] : [];
      });
      const draft = masterSpecificationDraftSchema.parse({ proposedName: name, customerOrInternalOwner: customers.find((customer) => customer.id === customerId)?.legal_name ?? "Unknown", industryApplication: requiredValue(form, "application"), productFamily: requiredValue(form, "productFamily"), developmentScope: requiredValue(form, "developmentScope"), workstreams, requirementSummary: reviewedSummary(requiredValue(form, "requirementSummary"), guidedValues.current.requirementSummary || linkedEnquiry?.requirement_summary || "", selectedParameters.length > 0, reviewedParameters.length), guidedParameters: reviewedParameters.length ? reviewedParameters : undefined, powerAndUnits: optionalValue(form, "powerAndUnits"), interfaces: optionalValue(form, "interfaces"), connectivityAndGnss: optionalValue(form, "connectivityAndGnss"), environmentAndIp: optionalValue(form, "environmentAndIp"), volumes: optionalValue(form, "volumes", blank(form, "estimatedVolume")), schedule: optionalValue(form, "schedule", blank(form, "targetTimeline")), requestedStandards: optionalValue(form, "requestedStandards"), exclusions: optionalValue(form, "exclusions") });
      const session = getStoredTestSession();
      if (session || demo || enquiryId.startsWith("demo-enquiry-")) {
        if (!demo || !actor || session?.user.id !== actor) throw new Error("Session changed. Reopen Sales.");
        const saved = saveDemoProposal(actor, {
          name, specification: snapshotParameters(draft), priority, nda_required: ndaRequired, status: "draft", stage: "proposed",
          customer: customers.find(item => item.id === customerId),
          primary_contact: contacts.find(item => item.id === contactId),
          enquiry_id: enquiryId === NONE ? null : enquiryId,
          application: blank(form, "application"), product_type: blank(form, "productFamily"),
          estimated_volume: blank(form, "estimatedVolume"), target_timeline: blank(form, "targetTimeline"),
          next_action: blank(form, "nextAction"), next_action_date: blank(form, "nextActionDate"),
        });
        resetCompletedDraft();
        onOpenChange(false);
        toast.success(saved.opportunity_number + " saved for this demo session. Refreshing the page clears it.");
        onDemoSaved?.(saved);
        await refresh(queryClient).catch(() => toast.error("Demo saved. Reopen Sales to refresh the list."));
        return;
      }
      const opportunity = await create({ data: { opportunityNumber: null, customerId, contactId: contactId === NONE ? null : contactId, enquiryId: enquiryId === NONE ? null : enquiryId, name, application: blank(form, "application"), productType: blank(form, "productFamily"), primarySalesOwnerUserId: null, ndaRequired, estimatedVolume: blank(form, "estimatedVolume"), targetTimeline: blank(form, "targetTimeline"), priority, nextAction: blank(form, "nextAction"), nextActionDate: blank(form, "nextActionDate") } });
      setKnownOpportunity({ id: opportunity.id, number: opportunity.opportunityNumber });
      if (opportunity.activityConfirmed === false) {
        toast.warning("Check the activity log for " + (opportunity.opportunityNumber || opportunity.id), {
          description: "The opportunity was created. Ask a Sales lead to verify its creation event before retrying any audit action. Do not create another proposal.",
          duration: Infinity,
          closeButton: true,
        });
      }
      let receipt: Awaited<ReturnType<typeof saveMasterSpecification>>;
      try {
        receipt = await saveSpecification({ data: { specificationId: null, opportunityId: opportunity.id, expectedVersion: 0, changeSummary: "Initial SYNTHETIC or proposed intake Master Specification", draft } });
      } catch (cause) {
        toast.error(`Opportunity ${opportunity.opportunityNumber ?? opportunity.id} was saved, but its Master Specification outcome needs reconciliation.`);
        return;
      }
      const warning = readbackWarning(receipt);
      if (warning) toast.warning(warning, { duration: Infinity, closeButton: true });
      const completed = { ...receipt, opportunityNumber: opportunity.opportunityNumber, opportunityId: opportunity.id, customerId, draft, warning };
      setCompletedSave(completed); setKnownOpportunity(null);
      try {
        await queryClient.invalidateQueries({queryKey:["sales_overview"]}, {throwOnError:true});
        if (warning) return;
        openVerifiedProposal(completed);
        toast.success(`Proposed project ${opportunity.opportunityNumber} saved with ${receipt.specificationNumber} rev ${receipt.versionNumber}`);
        resetCompletedDraft(); onOpenChange(false);
      } catch (cause) {
        setRefreshError(cause instanceof Error ? cause.message : "The sales list could not be refreshed.");
        if (!warning) toast.success(`Proposed project ${opportunity.opportunityNumber} saved with ${receipt.specificationNumber} rev ${receipt.versionNumber}.`);
      }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not create opportunity."); } finally { submitLock.current = false; setIsSubmitting(false); }
  }

   const mutationBlocked = Boolean(knownOpportunity || completedSave);
   return <><Dialog open={open} onOpenChange={handleOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><div className="flex flex-wrap items-start justify-between gap-2 pr-6"><div><DialogTitle>New proposed project</DialogTitle><DialogDescription>{demo ? "Demo only. The proposal and its specification clear on refresh or sign-out." : "This creates a sales opportunity and its versioned Master Specification. It does not create a committed project, approval, or customer notification."}</DialogDescription></div><Button type="button" variant="outline" size="sm" disabled={isSubmitting || mutationBlocked || Boolean(actor && !intake.policy)} onClick={() => setWizardOpen(true)}>Guided Requirement Wizard</Button>{intake.failed && <Button type="button" variant="link" onClick={intake.retry}>Retry intake settings</Button>}</div></DialogHeader>{knownOpportunity ? <div role="alert" className="border p-3"><p className="font-medium">Opportunity {knownOpportunity.number ?? knownOpportunity.id} was saved, but the Master Specification result is unverified.</p><p className="mt-1 text-sm">The proposal is retained. Do not submit it again; reconcile this opportunity through the refreshed Sales record before any further specification action.</p><Button type="button" variant="outline" className="mt-3" onClick={() => void refreshSalesOverview(false)} disabled={isRefreshing}>{isRefreshing ? "Refreshing…" : "Refresh Sales data"}</Button></div> : null}{completedSave?.warning ? (
  <section role="alert" className="space-y-2 rounded-md border p-3">
    <p className="font-medium">Check saved proposal {completedSave.opportunityNumber ?? completedSave.opportunityId}</p>
    <p className="text-sm">{completedSave.warning}</p>
    <Button type="button" variant="outline" disabled={isRefreshing || isSubmitting} onClick={() => void recheckProposal()}>
      {isRefreshing ? "Verifying…" : "Verify saved revision"}
    </Button>
  </section>
) : completedSave ? <div role="status" className="border p-3"><p className="font-medium">Proposed project {completedSave.opportunityNumber ?? "saved"} completed with {completedSave.specificationNumber} rev {completedSave.versionNumber}.</p><p className="mt-1 text-sm">The write completed. A sales-list refresh can be retried without submitting it again.</p><Button type="button" variant="outline" className="mt-3" onClick={() => void refreshSalesOverview(true)} disabled={isRefreshing}>{isRefreshing ? "Refreshing…" : "Retry sales refresh"}</Button></div> : null}{recoveryDismissalError ? <div role="alert" className="border p-3">This proposal cannot be closed while its Master Specification outcome is unverified. Refresh Sales data and reconcile the saved opportunity first.</div> : null}{refreshError ? <div role="alert" className="border p-3">Sales data refresh failed: {refreshError}</div> : null}<form ref={proposalForm} className="space-y-4" onSubmit={(event) => void submit(event)}><div className="grid gap-3 sm:grid-cols-2"><FieldSelect label="Customer" required value={customerId} onValueChange={(value) => { setCustomerId(value); setContactId(NONE); if (enquiryId !== NONE && enquiries.find((item) => item.id === enquiryId)?.customer?.id !== value) selectSourceEnquiry(NONE); else if (customerId && value !== customerId) clearGuidedInputs(); }} placeholder="Select customer" options={customers.map((customer) => ({ value: customer.id, label: `${customer.customer_code} · ${customer.legal_name}` }))} /><FieldSelect label="Contact" value={contactId} onValueChange={setContactId} options={[{ value: NONE, label: "Unknown / not linked yet" }, ...contactsForCustomer.map((contact) => ({ value: contact.id, label: contact.full_name }))]} /></div><div className="grid gap-3 sm:grid-cols-2"><div><Label>Proposed name</Label><Input name="name" required maxLength={240} placeholder="Possible / proposed project name" /></div>{sourceContact && !contactsForCustomer.length && <p role="status" className="text-sm text-muted-foreground">The enquiry contact is unavailable for this customer. No contact will be linked to the proposal.</p>}<FieldSelect label="Source enquiry" value={enquiryId} onValueChange={selectSourceEnquiry} options={[{ value: NONE, label: "No linked enquiry" }, ...enquiries.filter((enquiry) => enquiry.customer && (!customerId || enquiry.customer.id === customerId)).map((enquiry) => ({ value: enquiry.id, label: `${enquiry.enquiry_number} · ${enquiry.requirement_summary.slice(0, 48)}` }))]} /></div><div className="grid gap-3 sm:grid-cols-2"><TextField label="Industry / application" name="application" defaultValue={sourceEnquiry?.application ?? ""} /><TextField label="Product family" name="productFamily" defaultValue={sourceEnquiry?.product_type ?? ""} /><TextField label="Estimated volume" name="estimatedVolume" defaultValue={sourceEnquiry?.estimated_volume ?? ""} /><TextField label="Target timeline" name="targetTimeline" defaultValue={sourceEnquiry?.expected_timeline ?? ""} /></div><div><Label>Development scope</Label><Textarea name="developmentScope" required maxLength={2000} placeholder="What development is proposed? Use Unknown or To be confirmed where necessary." /></div><WorkstreamPicker values={workstreams} onChange={(next) => { guidedStreams.current = guidedStreams.current.filter((stream) => next.includes(stream)); setWorkstreams(next); }} /><div><Label>Requirement summary</Label><Textarea name="requirementSummary" defaultValue={sourceEnquiry?.requirement_summary ?? ""} required maxLength={8000} placeholder="Controlled summary of the proposed product need." /></div>{selectedParameters.length > 0 && <details className="border p-3"><summary className="cursor-pointer font-medium">Selected wizard parameters ({selectedParameters.length})</summary><p className="mt-2 text-sm text-muted-foreground">Review these draft suggestions before saving. Edit a value or uncheck a row to leave it out. The generated list will be stored as reviewed rows, once.</p><table className="mt-2 w-full text-left text-sm"><thead><tr><th scope="col">Parameter</th><th scope="col">Selected value</th></tr></thead><tbody>{selectedParameters.map(({id, value}) => <tr key={JSON.stringify([enquiryId, id])} className="border-t">
  <th scope="row" className="py-1 pr-3 font-medium">
    <label className="flex items-center gap-2">
      <input type="checkbox" name={"include-" + id} defaultChecked aria-label={"Include " + id} />
      <ParameterLabel id={id} />
    </label>
  </th>
  <td className="py-1">
    <Textarea name={"guided-" + id} aria-label={"Value for " + id} defaultValue={value} maxLength={2000} />
  </td>
</tr>)}</tbody></table></details>}<details className="border p-3" open={moreOptionsOpen} onToggle={(event) => setMoreOptionsOpen((event.currentTarget as HTMLDetailsElement).open)}><summary className="cursor-pointer font-medium">More Options</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><TextField label="Power / units" name="powerAndUnits" /><TextField label="Interfaces" name="interfaces" /><TextField label="Connectivity / GNSS" name="connectivityAndGnss" /><TextField label="Environment / IP" name="environmentAndIp" /><TextField label="Volumes" name="volumes" /><TextField label="Schedule" name="schedule" /><TextField label="Requested standards" name="requestedStandards" /><TextField label="Exclusions" name="exclusions" /></div></details><div className="grid gap-3 sm:grid-cols-3"><FieldSelect label="Priority" value={priority} onValueChange={(value) => setPriority(value as typeof priority)} options={["low", "medium", "high", "urgent"].map((value) => ({ value, label: value }))} /><div><Label>Next action</Label><Input name="nextAction" maxLength={1000} /></div><div><Label>Next action date</Label><Input name="nextActionDate" type="date" /></div></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ndaRequired} onChange={(event) => setNdaRequired(event.target.checked)} /> NDA required before detailed requirement intake</label><DialogFooter><Button type="submit" disabled={isSubmitting || mutationBlocked}>{isSubmitting ? "Saving…" : mutationBlocked ? "Reconciliation required" : "Save proposed project"}</Button></DialogFooter></form></DialogContent></Dialog><GuidedRequirementWizardDialog policy={intake.policy} open={wizardOpen} onOpenChange={setWizardOpen} readSelections={readSelections} onClearSelections={ids => reconcileSelections(ids, [])} onApplyDraft={applyGuidedDraft} /></>;
}

function FieldSelect({ label, value, onValueChange, options, placeholder, required = false }: { label: string; value: string; onValueChange: (value: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string; required?: boolean }) { return <div><Label>{label}</Label><Select value={value} onValueChange={onValueChange} required={required}><SelectTrigger><SelectValue placeholder={placeholder ?? `Select ${label.toLowerCase()}`} /></SelectTrigger><SelectContent>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>; }
function blank(form: FormData, field: string) { const value = String(form.get(field) ?? "").trim(); return value || null; }
function requiredValue(form: FormData, field: string) { return blank(form, field) ?? MASTER_SPECIFICATION_TBC; }
function optionalValue(form: FormData, field: string, fallback?: string | null) { return blank(form, field) ?? fallback ?? MASTER_SPECIFICATION_TBC; }
function TextField({ label, name, defaultValue }: { label: string; name: string; defaultValue?: string }) { return <div><Label>{label}</Label><Input name={name} maxLength={2000} defaultValue={defaultValue} placeholder="Unknown / To be confirmed" /></div>; }
function WorkstreamPicker({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) { const choices = ["HARDWARE", "FIRMWARE", "MECHANICAL", "TEST", "MANUFACTURING"]; return <fieldset><legend className="mb-2 text-sm font-medium">Engineering workstreams</legend><div className="flex flex-wrap gap-3">{choices.map((choice) => <label className="flex items-center gap-2 text-sm" key={choice}><input checked={values.includes(choice)} type="checkbox" onChange={(event) => onChange(event.target.checked ? [...values, choice] : values.filter((value) => value !== choice))} />{choice.charAt(0) + choice.slice(1).toLowerCase()}</label>)}</div></fieldset>; }