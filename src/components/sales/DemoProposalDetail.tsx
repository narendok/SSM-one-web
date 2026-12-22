import { demoProposals } from "@/lib/demo-enquiries";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function DemoProposalDetail({ actor, id, onClose }: { actor?: string; id: string; onClose: () => void }) {
  const proposal = demoProposals(actor ?? "").find(item => item.id === id);
  if (!proposal) return null;
  const { specification } = proposal;
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{proposal.opportunity_number} · {proposal.name}</DialogTitle>
          <DialogDescription>Demo draft · Cleared on refresh or sign-out. No project or approval has been created.</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 text-sm">
          {Object.entries(specification).map(([key, value]) =>
            key === "guidedParameters" || !value ? null : (
              <div key={key}>
                <dt className="font-medium capitalize">{key.replace(/([A-Z])/g, " $1")}</dt>
                <dd className="whitespace-pre-wrap break-words">{Array.isArray(value) ? value.join(", ") : String(value)}</dd>
              </div>
            )
          )}
        </dl>
        {!!specification.guidedParameters?.length && (
          <table className="w-full text-left text-sm">
            <caption>Reviewed parameters</caption>
            <thead><tr><th scope="col">Parameter</th><th scope="col">Value</th><th scope="col">Unit</th></tr></thead>
            <tbody>{specification.guidedParameters.map(row => (
              <tr key={row.id}><th scope="row" className="py-2 pr-3">{row.question}<span className="block text-xs font-normal text-muted-foreground">{row.id}</span></th><td className="break-all">{row.value}</td><td>{row.unit || "—"}</td></tr>
            ))}</tbody>
          </table>
        )}
      </DialogContent>
    </Dialog>
  );
}
