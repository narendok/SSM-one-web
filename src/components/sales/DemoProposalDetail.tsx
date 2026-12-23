import { EnquiryComparison, type EnquiryComparisonProps } from "./EnquiryComparison";
import { CustomerBaselineDrafts } from "./CustomerBaselineDrafts";
import { demoProposals } from "@/lib/demo-enquiries";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function DemoProposalDetail({ actor, id, onClose, sourceEnquiry, onOpenSourceEnquiry }: EnquiryComparisonProps & { actor?: string; id: string; onClose: () => void }) {
  const proposal = demoProposals(actor ?? "").find(item => item.id === id);
  if (!proposal) return null;
  const { specification } = proposal;
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{proposal.opportunity_number} · {proposal.name}</DialogTitle>
          <DialogDescription>Demo draft · Cleared on refresh or sign-out. No project or approval has been created.</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 text-sm">
          {Object.entries({
            proposedName: specification.proposedName,
            customerOrInternalOwner: specification.customerOrInternalOwner,
            industryApplication: specification.industryApplication,
            productFamily: specification.productFamily,
            workstreams: specification.workstreams,
          }).map(([key, value]) =>
            !value ? null : (
              <div key={key}>
                <dt className="font-medium capitalize">{key.replace(/([A-Z])/g, " $1")}</dt>
                <dd className="whitespace-pre-wrap break-words">{Array.isArray(value) ? value.join(", ") : String(value)}</dd>
              </div>
            )
          )}
        </dl>
        {sourceEnquiry?.id === proposal.enquiry_id && <EnquiryComparison sourceEnquiry={sourceEnquiry}
          onOpenSourceEnquiry={onOpenSourceEnquiry} rows={specification.guidedParameters} />}
        <CustomerBaselineDrafts
          key={proposal.id}
          reference={proposal.opportunity_number + " · Demo proposal"}
          source={specification}
        />
      </DialogContent>
    </Dialog>
  );
}
