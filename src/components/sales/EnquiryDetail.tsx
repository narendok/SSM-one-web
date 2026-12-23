import { originalIntake } from "@/lib/intake-policy";
import { DraftEnquiryEditor } from "./DraftEnquiryEditor";
import { useIntakePolicy } from "./useIntakePolicy";
import { useServerFn } from "@tanstack/react-start";
import { linkEnquiryCustomer } from "@/lib/sales.functions";
import { toast } from "sonner";
import { getStoredTestSession } from "@/lib/demo-auth";
import { linkDemoCustomer } from "@/lib/demo-enquiries";
import { useState } from "react";
import type { SalesCustomer } from "@/lib/sales";
import { EnquiryRequirements } from "./EnquiryRequirements";
import type { SalesEnquiry, SalesOpportunity } from "@/lib/sales";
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

type EnquiryDetailProps = {
  enquiry: SalesEnquiry | null;
  actorId?: string;
  canEdit?: boolean;
  customers?: SalesCustomer[];
  onLinked?: () => void;
  linkedOpportunities?: SalesOpportunity[];
  onOpenOpportunity?: (opportunity: SalesOpportunity) => void;
  onStartProposal?: (enquiry: SalesEnquiry) => void;
  onOpenChange: (open: boolean) => void;
};

export function EnquiryDetail(props: EnquiryDetailProps) {
  const { actorId, enquiry, canEdit, linkedOpportunities } = props;
  const context = [actorId, enquiry?.id, enquiry?.status, Boolean(canEdit), Boolean(linkedOpportunities?.length)];
  return <EnquiryDetailSession key={JSON.stringify(context)} {...props} />;
}
function EnquiryDetailSession({
  enquiry, actorId, canEdit = false,
  linkedOpportunities = [],
  customers = [], onLinked,
  onOpenOpportunity,
  onStartProposal,
  onOpenChange,
}: EnquiryDetailProps) {
  const [linkError, setLinkError] = useState(false);
  const [editing, setEditing] = useState(false);
  const actor = getStoredTestSession()?.user.id;
  const demo = Boolean(actor && actor === actorId && enquiry?.id.startsWith("demo-enquiry-"));
  const editable = Boolean(enquiry && canEdit && actorId && enquiry.status === "draft" &&
    !linkedOpportunities.length && (demo || (!actor && realId.test(enquiry.id))));
  const settings = useIntakePolicy(actorId, editing && editable && !demo);
  const policy = demo ? originalIntake : settings.policy;
  return (
    <>
    <Dialog open={Boolean(enquiry) && !(editing && editable)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{enquiry?.enquiry_number ?? "Enquiry"}</DialogTitle>
          <DialogDescription>
            {enquiry?.customer?.legal_name ?? "Customer not linked"} · {enquiry?.enquiry_date}
          </DialogDescription>
        </DialogHeader>
        {enquiry && (
          <div className="space-y-4 text-sm">
            {enquiry.id.startsWith("demo-enquiry-") && (
              <p className="rounded-md bg-muted p-2 text-xs">Demo draft · Only in this tab until refresh or sign-out.</p>
            )}
            <div>
              <p className="font-medium">Requirement</p>
              <EnquiryRequirements key={enquiry.id} summary={enquiry.requirement_summary} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Source:</span> {enquiry.source}
              </p>
              <p>
                <span className="text-muted-foreground">Priority:</span> {enquiry.priority}
              </p>
              <p>
                <span className="text-muted-foreground">Application:</span>{" "}
                {enquiry.application ?? "Not provided"}
              </p>
              <p>
                <span className="text-muted-foreground">Product family:</span>{" "}
                {enquiry.product_type ?? "Not provided"}
              </p>
              <p className="break-words">
                <span className="text-muted-foreground">Estimated volume:</span>{" "}
                {enquiry.estimated_volume || "Not provided"}
              </p>
              <p className="break-words">
                <span className="text-muted-foreground">Expected timeline:</span>{" "}
                {enquiry.expected_timeline || "Not provided"}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <h3 className="font-medium">Next action</h3>
              <p className="whitespace-pre-wrap break-words">{enquiry.next_action || "No action recorded"}</p>
              <p className="text-xs text-muted-foreground">
                Due {enquiry.next_action_date ? (
                  <time dateTime={enquiry.next_action_date}>{enquiry.next_action_date}</time>
                ) : "date not set"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Enquiry status:</span>
              <Badge variant="outline">{enquiry.status.replaceAll("_", " ")}</Badge>
            </div>
            {linkedOpportunities.map((linkedOpportunity) => (
              <div key={linkedOpportunity.id} className="space-y-1 border p-3">
                <p className="font-medium">Linked opportunity</p>
                <p>
                  {linkedOpportunity.opportunity_number} · {linkedOpportunity.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {linkedOpportunity.stage.replaceAll("_", " ")} ·{" "}
                  {linkedOpportunity.status.replaceAll("_", " ")}
                </p>
                {onOpenOpportunity && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenOpportunity(linkedOpportunity)}
                  >
                    Open linked opportunity
                  </Button>
                )}
              </div>
            ))}
            {linkedOpportunities.length === 0 && (
              <p className="rounded-md border p-3 text-sm text-muted-foreground">
                Create a proposed project with a linked customer to prepare department review from its saved specification.
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          {editable && <Button type="button" variant="outline" onClick={() => setEditing(true)}>Edit draft requirements</Button>}
          {enquiry && !enquiry.customer && onStartProposal && (
            enquiry.id.startsWith("demo-enquiry-") && onLinked ? (
              <form key={enquiry.id} className="flex flex-wrap items-center gap-2" onSubmit={event => {
                event.preventDefault();
                const id = new FormData(event.currentTarget).get("customer");
                const customer = customers.find(item => item.id === id);
                const actor = getStoredTestSession()?.user.id;
                if (!actor || !customer || !linkDemoCustomer(actor, enquiry.id, customer)) {
                  setLinkError(true);
                  return;
                }
                setLinkError(false);
                onLinked();
              }}>
                <select name="customer" required aria-label="Demo customer" defaultValue=""
                  className="max-w-full rounded-md border bg-background p-2 text-sm">
                  <option value="">Select a demo customer</option>
                  {customers.map(item => <option key={item.id} value={item.id}>{item.customer_code} · {item.legal_name}</option>)}
                </select>
                <Button type="submit">Link demo customer</Button>
                {linkError && <p role="alert">Reopen this enquiry to check its customer.</p>}
              </form>
            ) : onLinked && !getStoredTestSession() && enquiry.status === "draft" &&
              !enquiry.contact_id && !linkedOpportunities.length && realId.test(enquiry.id) ? (
              <LinkDraftCustomer key={enquiry.id + enquiry.updated_at} enquiry={enquiry} customers={customers} refresh={onLinked} />
            ) : <p className="text-sm">A linked customer is required to start a proposal from this enquiry.</p>
          )}
          {enquiry?.customer && onStartProposal && (
            <Button type="button" onClick={() => onStartProposal(enquiry)}>
              Start proposed project
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {editing && editable && enquiry && (policy ? <DraftEnquiryEditor key={actorId + ":" + enquiry.id} demoActor={demo ? actorId : undefined} enquiry={enquiry} policy={policy} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onLinked?.(); }} /> : <Dialog open onOpenChange={open => !open && setEditing(false)}><DialogContent><DialogHeader><DialogTitle>{settings.failed ? "Intake settings unavailable" : "Loading intake settings"}</DialogTitle></DialogHeader>{settings.failed && <Button onClick={settings.retry}>Retry</Button>}<Button onClick={() => setEditing(false)}>Close</Button></DialogContent></Dialog>)}
    </>
  );
}

const realId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function LinkDraftCustomer({ enquiry, customers, refresh }: {
  enquiry: SalesEnquiry; customers: SalesCustomer[]; refresh: () => void;
}) {
  const link = useServerFn(linkEnquiryCustomer);
  const [state, setState] = useState<"ready" | "saving" | "check">("ready");
  const available = customers.filter(item => realId.test(item.id) && item.status === "active" && !item.is_sample);
  if (state === "check") return <div role="status">
    Check the refreshed customer before starting a proposal.
    <Button type="button" variant="outline" onClick={refresh}>Refresh enquiry</Button>
  </div>;
  return <form className="grid gap-2" onSubmit={async event => {
    event.preventDefault();
    const customerId = new FormData(event.currentTarget).get("customer");
    if (state !== "ready" || typeof customerId !== "string" || !available.some(item => item.id === customerId)) return;
    setState("saving");
    try {
      const receipt = await link({data:{customerId, enquiryId: enquiry.id, updatedAt: enquiry.updated_at}});
      if (!receipt.activityConfirmed) toast.warning("Customer linked. Verify the activity log separately.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Check the customer link before retrying.");
    } finally {
      setState("check");
      refresh();
    }
  }}>
    <select aria-label="Existing customer" name="customer" required defaultValue="" disabled={state === "saving"}
      className="min-w-0 max-w-full rounded-md border bg-background p-2">
      <option value="">Choose an active customer</option>
      {available.map(item => <option key={item.id} value={item.id}>{item.customer_code} · {item.legal_name}</option>)}
    </select>
    <Button type="submit" disabled={!available.length || state === "saving"}>
      {state === "saving" ? "Linking…" : "Link customer to draft"}
    </Button>
  </form>;
}
