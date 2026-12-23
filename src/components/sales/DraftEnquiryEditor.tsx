import { getStoredTestSession } from "@/lib/demo-auth";
import { reviseDemoEnquiry } from "@/lib/demo-enquiries";
import { replaceEnquiryAnswer } from "@/lib/guided-requirement-bridge";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { reviseDraftEnquiry } from "@/lib/sales.functions";
import { readEnquiryGuidedParameters, invalidGuidedSelection, type GuidedMasterSpecFields } from "@/lib/guided-requirement-bridge";
import { type IntakePolicy } from "@/lib/intake-policy";
import type { SalesEnquiry } from "@/lib/sales";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { GuidedRequirementWizardDialog } from "./GuidedRequirementWizardDialog";
import { ParameterLabel } from "./EnquiryRequirements";

export function DraftEnquiryEditor({ demoActor, enquiry, policy, onClose, onSaved }: {
  demoActor?: string; enquiry: SalesEnquiry; policy: IntakePolicy; onClose: () => void; onSaved: () => void;
}) {
  const revise = useServerFn(reviseDraftEnquiry);
  const client = useQueryClient();
  const [summary, setSummary] = useState(enquiry.requirement_summary);
  const [wizard, setWizard] = useState(false);
  const [rowEdits, setRowEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState(false);
  const rows = readEnquiryGuidedParameters(summary);
  function currentSummary() {
    let result = summary;
    for (const [id, value] of Object.entries(rowEdits)) {
      if (!value.trim() || /[\r\n]/.test(value)) return null;
      result = replaceEnquiryAnswer(result, id, value.trim());
    }
    return result.length <= 4000 ? result : null;
  }
  const preview = currentSummary();
  const [original] = useState(enquiry);
  function apply(fields: GuidedMasterSpecFields, restored?: string[]) {
    if (restored && (restored.length !== rows.length || rows.some((row, i) => row.id !== restored[i])))
      return "The selection changed. Reopen the wizard.";
    if (invalidGuidedSelection(summary)) return "Correct the existing parameter list first.";
    const block = /^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m;
    const next = fields.selectedParameters;
    const replacement = next.length ? "Selected Master Parameters (" + next.length + "):\n" +
      next.map(row => row.id + ": " + row.value).join("\n") : "";
    const result = block.test(summary) ? summary.replace(block, () => replacement).trim()
      : [summary.trim(), replacement].filter(Boolean).join("\n\n");
    if (result.length > 4000) return "Shorten the selected values to fit the enquiry summary.";
    setSummary(result);
    setRowEdits({});
  }
  async function save() {
    if (saving || check) return;
    const latest = currentSummary();
    if (!latest || latest.trim().length < 3 || invalidGuidedSelection(latest)) {
      toast.error("Check the summary and selected parameter list."); return;
    }
    setSaving(true);
    try {
      const session = getStoredTestSession();
      if (session || demoActor || original.id.startsWith("demo-enquiry-")) {
        if (!demoActor || session?.user.id !== demoActor || !reviseDemoEnquiry(demoActor, original, latest.trim()))
          throw new Error("Reopen the demo enquiry.");
        setCheck(true);
        await client.invalidateQueries({ queryKey: ["sales_overview"] }, { throwOnError: true });
        onSaved();
        return;
      }
      const result = await revise({ data: { enquiryId: enquiry.id, updatedAt: original.updated_at, requirementSummary: latest.trim() } });
      if (!result.activityConfirmed) toast.warning("Draft saved. Verify the activity log separately.");
      setCheck(true);
      await client.invalidateQueries({ queryKey: ["sales_overview"] }, { throwOnError: true });
      onSaved();
    } catch {
      setCheck(true);
      toast.error("Refresh the enquiry to confirm the saved version before editing again.");
    } finally { setSaving(false); }
  }
  return <>
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Edit draft enquiry</DialogTitle>
          <DialogDescription>{demoActor && "Demo edits clear on refresh or sign-out. "}Changes apply to this enquiry before a proposal is linked.</DialogDescription></DialogHeader>
        <Button type="button" variant="outline" disabled={saving || check} onClick={() => { const latest = currentSummary(); if (!latest) { toast.error("Check selected values."); return; } setSummary(latest); setRowEdits({}); setWizard(true); }}>Guided Requirement Wizard</Button>
        <label className="text-sm font-medium">Requirement summary
          <Textarea value={preview ?? summary} maxLength={4000} disabled={saving || check || preview === null} onChange={event => { setSummary(event.target.value); setRowEdits({}); }} />
        </label>
        {preview === null && <p role="alert">Enter a single nonblank line per answer and keep the total within 4,000 characters.</p>}
        {!!rows.length && <section aria-label="Selected parameter review" className="space-y-2">
          <h3 className="font-medium">Review selected parameters</h3>
          <table className="w-full table-fixed text-left text-sm"><thead><tr>
            <th scope="col" className="w-1/2">Parameter</th><th scope="col">Selected value</th>
          </tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-t align-top">
            <th scope="row" className="py-2 pr-2 font-medium"><ParameterLabel id={row.id} /></th>
            <td className="py-2"><Textarea aria-label={"Review " + row.id} value={rowEdits[row.id] ?? row.value}
              maxLength={2000} disabled={saving || check} onChange={event => { const value = event.target.value; setRowEdits(current => ({ ...current, [row.id]: value })); }} /></td>
          </tr>)}</tbody></table>
        </section>}
        {check ? <Button onClick={async () => { await client.invalidateQueries({ queryKey: ["sales_overview"] }); onSaved(); }}>Refresh and close</Button>
          : <Button disabled={saving || preview === null || preview.trim() === original.requirement_summary.trim()} onClick={() => void save()}>{saving ? "Saving…" : "Save changes"}</Button>}
      </DialogContent>
    </Dialog>
    <GuidedRequirementWizardDialog open={wizard} policy={policy} onOpenChange={setWizard}
      readSelections={() => rows.map(row => ({ ...row, included: true }))} onApplyDraft={apply}
      onClearSelections={ids => {
        if (ids.length !== rows.length || rows.some((row, i) => row.id !== ids[i])) return "Reopen the wizard.";
        setRowEdits({});
        setSummary(summary.replace(/^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m, "").trim());
      }} />
  </>;
}
