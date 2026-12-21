import { IntakeRevisions } from "./IntakeRevisions";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const groups = [
  [1, "Vehicle & Power"], [2, "Hardware I/O"], [3, "Network & Peripherals"],
  [4, "Harness Scheme"], [5, "Mounting & Dimensions"], [6, "Production Batches"],
  [7, "Environmental & DVP"],
] as const;

export function IntakeGroupPreview({ actor }: { actor?: string }) {
  const [hidden, setHidden] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const visible = groups.filter(([id]) => !hidden.includes(id));
  return (
    <details className="rounded-lg border bg-card p-4">
      <summary className="cursor-pointer font-medium">Sales intake wizard · {visible.length} groups selected</summary>
      <p className="my-3 text-sm text-muted-foreground">
        Preview the steps for a new enquiry. Preview changes stay local until a revision is saved, approved and published.
      </p>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Include in preview</legend>
        {groups.map(([id, label]) => (
          <label className="flex items-center gap-2 text-sm" key={id}>
            <input type="checkbox" checked={!hidden.includes(id)}
              onChange={() => setHidden((prior) => prior.includes(id) ? prior.filter((item) => item !== id) : [...prior, id])} />
            {label}
          </label>
        ))}
      </fieldset>
      {!visible.length && <p role="alert" className="mt-2 text-sm">Select at least one group.</p>}
      <div className="mt-4 flex gap-2">
        <Button type="button" disabled={!visible.length} onClick={() => setOpen(true)}>Preview wizard</Button>
        <Button type="button" variant="outline" disabled={!hidden.length} onClick={() => setHidden([])}>Reset groups</Button>
      </div>
      {actor && <IntakeRevisions actor={actor} ids={visible.map(([id]) => id)} labels={Object.fromEntries(groups)}
        preview={(ids) => {
          setHidden(groups.filter(([id]) => !ids.includes(id)).map(([id]) => id));
          setOpen(true);
        }} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[92vh] flex-col sm:max-w-[96vw]">
          <DialogHeader>
            <DialogTitle>Sales intake preview</DialogTitle>
            <DialogDescription>Use sample values only. This preview cannot submit an enquiry or publish settings.</DialogDescription>
          </DialogHeader>
          <iframe title="Sales intake preview" className="min-h-0 w-full flex-1 rounded border"
            src={"/auto-guided-requirement-wizard.html?previewGroups=" + visible.map(([id]) => id).join(",")} />
        </DialogContent>
      </Dialog>
    </details>
  );
}
