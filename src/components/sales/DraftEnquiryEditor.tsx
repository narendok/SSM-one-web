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

export function DraftEnquiryEditor({ enquiry, policy, onClose, onSaved }: {
  enquiry: SalesEnquiry; policy: IntakePolicy; onClose: () => void; onSaved: () => void;
}) {
  const revise = useServerFn(reviseDraftEnquiry);
  const client = useQueryClient();
  const [summary, setSummary] = useState(enquiry.requirement_summary);
  const [wizard, setWizard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState(false);
  const rows = readEnquiryGuidedParameters(summary);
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
  }
  async function save() {
    if (saving || check) return;
    if (summary.trim().length < 3 || invalidGuidedSelection(summary)) {
      toast.error("Check the summary and selected parameter list."); return;
    }
    setSaving(true);
    try {
      const result = await revise({ data: { enquiryId: enquiry.id, updatedAt: enquiry.updated_at, requirementSummary: summary.trim() } });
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
          <DialogDescription>Changes apply to this enquiry before a proposal is linked.</DialogDescription></DialogHeader>
        <Button type="button" variant="outline" disabled={saving || check} onClick={() => setWizard(true)}>Guided Requirement Wizard</Button>
        <label className="text-sm font-medium">Requirement summary
          <Textarea value={summary} maxLength={4000} disabled={saving || check} onChange={event => setSummary(event.target.value)} />
        </label>
        {check ? <Button onClick={async () => { await client.invalidateQueries({ queryKey: ["sales_overview"] }); onSaved(); }}>Refresh and close</Button>
          : <Button disabled={saving || summary.trim() === enquiry.requirement_summary.trim()} onClick={() => void save()}>{saving ? "Saving…" : "Save changes"}</Button>}
      </DialogContent>
    </Dialog>
    <GuidedRequirementWizardDialog open={wizard} policy={policy} onOpenChange={setWizard}
      readSelections={() => rows.map(row => ({ ...row, included: true }))} onApplyDraft={apply}
      onClearSelections={ids => {
        if (ids.length !== rows.length || rows.some((row, i) => row.id !== ids[i])) return "Reopen the wizard.";
        setSummary(summary.replace(/^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m, "").trim());
      }} />
  </>;
}
