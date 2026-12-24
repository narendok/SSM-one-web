import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { reviewedSummary } from "@/lib/guided-requirement-bridge";
import { snapshotRows } from "@/lib/snapshot-parameters";
import { ParameterLabel } from "./EnquiryRequirements";
import type { IntakeDraft } from "./PrivateDraft";

export function ClientSpecReview({
  draft,
  onApply,
  disabled,
}: {
  draft: IntakeDraft;
  onApply: (rows: IntakeDraft["rows"], notes: string) => void;
  disabled: boolean;
}) {
  const [edits, setEdits] = useState<Record<string, string> | null>(null);
  const [search, setSearch] = useState("");
  const changed = Object.keys(edits ?? {}).length;
  function close() {
    if (!changed || window.confirm("Discard your unapplied answer changes?")) setEdits(null);
  }
  let notes = draft.description.trim();
  let error = "";
  let rows: ReturnType<typeof snapshotRows> = [];
  if (edits) {
    try {
      notes = reviewedSummary(
        draft.description,
        draft.generated,
        !!draft.generated,
        draft.rows.length,
      ).trim();
      rows = snapshotRows(draft.rows);
    } catch (e) {
      error = e instanceof Error ? e.message : "Check the requirement detail.";
    }
  }
  const visible = rows.filter((row) =>
    [row.id, row.value, "question" in row ? row.question : "", "unit" in row ? row.unit : ""]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const invalid = Object.entries(edits ?? {}).find(([, v]) => !v.trim() || v.trim().length > 2000);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setSearch("");
          setEdits({});
        }}
      >
        Review spec sheet
      </Button>
      <Dialog
        open={edits !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Review spec sheet</DialogTitle>
            <DialogDescription>
              Intake revision {draft.policy.revision} · Changes apply to your form. Save privately
              or submit separately.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
            <h3 className="break-words font-medium">
              {draft.title.trim() || "Title required before submission"}
            </h3>
            <p className="break-words">
              Customer reference · {draft.customerReference.trim() || "None"}
            </p>
            <p className="whitespace-pre-wrap break-words">
              {notes || "Requirement detail required before submission"}
            </p>
            {error ? (
              <p role="alert">{error}</p>
            ) : rows.length === 0 ? (
              <p>No parameters selected. Use the wizard to add requirements.</p>
            ) : (
              <>
                <div className="sticky top-0 space-y-1 bg-background py-2">
                  <Input
                    aria-label="Find parameter"
                    placeholder="Search ID, parameter, unit or original answer"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <p>
                    {visible.length} of {rows.length} parameters · {changed} changed
                  </p>
                </div>
                {visible.map(({ id, value }) => (
                  <label key={id} className="grid gap-2 border-t pt-3 sm:grid-cols-2">
                    <ParameterLabel id={id} />
                    <Textarea
                      aria-label={"Answer for " + id}
                      value={edits?.[id] ?? value}
                      onChange={(event) => {
                        const next = { ...edits };
                        if (event.target.value === value) delete next[id];
                        else next[id] = event.target.value;
                        setEdits(next);
                      }}
                    />
                  </label>
                ))}
              </>
            )}
          </div>
          {invalid && <p role="alert">{invalid[0]} needs an answer of 1–2,000 characters.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" type="button" onClick={close}>
              Back to form
            </Button>
            <Button
              type="button"
              disabled={disabled || !!error || !!invalid || !changed}
              onClick={() => {
                onApply(
                  draft.rows.map(({ id, value }) => ({ id, value: (edits?.[id] ?? value).trim() })),
                  notes,
                );
                setEdits(null);
              }}
            >
              Apply changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
