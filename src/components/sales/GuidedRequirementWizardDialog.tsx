import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { guidedStateToMasterSpecFields, type GuidedMasterSpecFields } from "@/lib/guided-requirement-bridge";

interface GuidedRequirementWizardDialogProps {
  open: boolean;
  policy?: { groups: number[]; revision: number };
  readSelections?: () => Array<{ id: string; value: string; included: boolean }>;
  onOpenChange: (open: boolean) => void;
  onClearSelections?: (ids: string[]) => string | void;
  onApplyDraft: (fields: GuidedMasterSpecFields, restored?: string[]) => void | string;
}

export function GuidedRequirementWizardDialog({
  open,
  policy,
  readSelections,
  onOpenChange,
  onClearSelections,
  onApplyDraft,
}: GuidedRequirementWizardDialogProps) {
  const [discard, setDiscard] = useState<"close" | "retry" | null>(null);
  useEffect(() => { if (!open) setDiscard(null); }, [open]);
  function leave(action: "close" | "retry", confirmed = false) {
    const frame = iframeRef.current?.contentWindow as (Window & {hasUnsentWizardChanges?: () => boolean}) | null;
    if (!confirmed && frame?.hasUnsentWizardChanges?.()) {
      setDiscard(action);
      return;
    }
    setDiscard(null);
    if (action === "retry") setAttempt(value => value + 1);
    else onOpenChange(false);
  }
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const restoredFrame = useRef<Window | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [restore, setRestore] = useState<"waiting" | "timeout" | "ready">("waiting");
  const expectsRestore = Boolean(readSelections);
  useEffect(() => {
    if (!open || !expectsRestore) return;
    setRestore("waiting");
    const timer = window.setTimeout(() => {
      setRestore(current => current === "waiting" ? "timeout" : current);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [open, expectsRestore, attempt]);

  const [bridgeId] = useState(() => `ssm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [lastStatus, setLastStatus] = useState<string | null>(null);

  const iframeSrc = useMemo(() => {
    const params = new URLSearchParams({ bridge: bridgeId });
    if (expectsRestore) params.set("waitForSelections", "1");
    if (policy) params.set("intakeGroups", policy.groups.join(","));
    if (typeof document !== "undefined") {
      const sheet = document.querySelector('link[rel="stylesheet"]')?.getAttribute("href");
      if (sheet && sheet.startsWith("/")) {
        params.set("styles", sheet);
      }
    }
    return `/auto-guided-requirement-wizard.html?${params.toString()}`;
  }, [bridgeId, policy, expectsRestore]);

  useEffect(() => {
    if (!open) return;
    setLastStatus(null);
    function handleMessage(event: MessageEvent) {
      if (!iframeRef.current?.contentWindow || event.origin !== window.location.origin || event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.type === "SSM_GUIDED_SELECTIONS_RESTORED" && event.data.bridgeId === bridgeId) {
        restoredFrame.current = iframeRef.current.contentWindow;
        setRestore("ready");
        return;
      }
      if (event.data?.type !== "SSM_GUIDED_REQUIREMENT_DRAFT") return;
      if (event.data?.bridgeId !== bridgeId) return;

      if (expectsRestore && restoredFrame.current !== event.source) {
        iframeRef.current.contentWindow.postMessage({
          type: "SSM_GUIDED_REQUIREMENT_DRAFT_RECEIVED", bridgeId, error: true,
          message: "Wait for saved selections to load before sending the draft.",
        }, window.location.origin);
        return;
      }
      const rawConfig = event.data?.wizardConfiguration;
      if (!rawConfig || typeof rawConfig !== "object" || Array.isArray(rawConfig)) {
        iframeRef.current?.contentWindow?.postMessage(
          { type: "SSM_GUIDED_REQUIREMENT_DRAFT_RECEIVED", bridgeId, error: true, message: "Invalid wizard draft payload." },
          window.location.origin,
        );
        return;
      }

      const mapped = guidedStateToMasterSpecFields(rawConfig as Record<string, unknown>);
      const removed = event.data.removedSelectionIds;
      const clearing = onClearSelections && Array.isArray(removed) && removed.length > 0 &&
        removed.every(id => typeof id === "string" && /^INT-\d{4}$/.test(id)) &&
        rawConfig.masterRequirements && typeof rawConfig.masterRequirements === "object" &&
        !Array.isArray(rawConfig.masterRequirements) && !Object.keys(rawConfig.masterRequirements).length;
      // A filtered-out answer must never look like an intentional exclusion.
      const invalidSelection = expectsRestore && event.data.restoredSelectionIds !== undefined &&
        (!rawConfig.masterRequirements || typeof rawConfig.masterRequirements !== "object" ||
          Array.isArray(rawConfig.masterRequirements) ||
          Object.keys(rawConfig.masterRequirements).length !== mapped.selectedParameters.length);
      const noChanges = !clearing && mapped.mappedFieldCount === 0;
      if (noChanges) {
        setLastStatus("No parameters transferred. Select a requirement and send the draft again.");
      } else {
        const oversized = Object.entries(rawConfig.masterRequirements ?? {}).find(
          ([id, value]) =>
            /^INT-\d{4}$/.test(id) && typeof value === "string" && value.trim().length > 2000,
        );
        const message = oversized
          ? oversized[0] + " exceeds 2,000 characters. Shorten the value before sending."
          : invalidSelection ? "Check blank or invalid parameter rows before applying this selection."
          : clearing ? onClearSelections!(removed) : onApplyDraft(mapped, event.data.restoredSelectionIds);
        if (message) {
          setLastStatus(message);
          iframeRef.current?.contentWindow?.postMessage(
            { type: "SSM_GUIDED_REQUIREMENT_DRAFT_RECEIVED", bridgeId, error: true, message },
            window.location.origin,
          );
          return;
        }
      }
      iframeRef.current?.contentWindow?.postMessage(
        { type: "SSM_GUIDED_REQUIREMENT_DRAFT_RECEIVED", bridgeId, saved: false, noChanges },
        window.location.origin,
      );
      if (!noChanges) onOpenChange(false);
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [open, bridgeId, expectsRestore, onClearSelections, onApplyDraft, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={next => next ? onOpenChange(true) : leave("close")}>
      <DialogContent className="flex h-[92vh] max-w-[96vw] flex-col gap-2 p-3 sm:max-w-[1440px]">
        <DialogHeader className="flex-row items-center justify-between space-y-0 border-b pb-2 pr-8">
          <div>
            <DialogTitle className="text-base">Auto-Guided Requirement Wizard</DialogTitle>
            <DialogDescription className="text-xs">
              {policy && <>Intake revision {policy.revision}. </>}Review configurable customer requirement groups and selected parameters. Click{" "}
              <span className="font-medium text-foreground">Send Guided Draft to SSM</span> to apply your selections to the current draft.
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" asChild>
              <a href="/design-previews/master-700-parameters.html" target="_blank" rel="noreferrer">
                Open parameter reference
              </a>
            </Button>
          </div>
        </DialogHeader>
        {lastStatus ? <p role="status" className="text-xs text-muted-foreground">{lastStatus}</p> : null}
        {expectsRestore && restore === "waiting" && <p role="status">Loading saved selections…</p>}
        {expectsRestore && restore === "timeout" && (
          <div role="alert" className="flex items-center justify-between gap-2 text-sm">
            Wizard did not confirm loading your selections. Retry keeps the form draft but discards unsent wizard edits.
            <Button type="button" variant="outline" onClick={() => leave("retry")}>Retry wizard</Button>
          </div>
        )}
        {discard && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
            Unsent wizard changes will be lost. Your existing form draft will stay unchanged.
            <Button type="button" size="sm" onClick={() => setDiscard(null)}>Keep editing</Button>
            <Button type="button" size="sm" variant="destructive" onClick={() => leave(discard, true)}>
              {discard === "retry" ? "Discard and retry" : "Discard changes"}
            </Button>
          </div>
        )}
        <iframe
          key={attempt}
          ref={iframeRef}
          src={iframeSrc}
          onLoad={(event) => {
            if (!readSelections) return;
            restoredFrame.current = null;
            event.currentTarget.contentWindow?.postMessage({
              type: "SSM_GUIDED_RESTORE_SELECTIONS", bridgeId, rows: readSelections(),
            }, window.location.origin);
          }}
          title="Auto-Guided Requirement Wizard"
          className="h-full w-full flex-1 rounded-md border bg-background"
        />
      </DialogContent>
    </Dialog>
  );
}
