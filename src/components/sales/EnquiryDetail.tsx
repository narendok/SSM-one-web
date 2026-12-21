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

export function EnquiryDetail({
  enquiry,
  linkedOpportunities = [],
  onOpenOpportunity,
  onStartProposal,
  onOpenChange,
}: {
  enquiry: SalesEnquiry | null;
  linkedOpportunities?: SalesOpportunity[];
  onOpenOpportunity?: (opportunity: SalesOpportunity) => void;
  onStartProposal?: (enquiry: SalesEnquiry) => void;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={Boolean(enquiry)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{enquiry?.enquiry_number ?? "Enquiry"}</DialogTitle>
          <DialogDescription>
            {enquiry?.customer?.legal_name ?? "Customer not linked"} · {enquiry?.enquiry_date}
          </DialogDescription>
        </DialogHeader>
        {enquiry && (
          <div className="space-y-4 text-sm">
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
                This enquiry has no linked opportunity. Department review routing is currently
                unavailable.
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          {enquiry && onStartProposal && (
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
  );
}
