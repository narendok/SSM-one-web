import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";
import type { Offer } from "./QuoteComparison";

const stages = {
  RECOMMEND: "Purchase recommendation",
  PUR: "Purchase lead approval",
  FIN: "Finance lead approval",
};
const action = z.enum(["RECOMMEND", "PUR", "FIN"]);
const schema = z.object({
  stage: action,
  vendor: z.string(),
  rfq: z.string(),
  revision: z.number().int().positive(),
  currency: z.string(),
  terms: z.string().nullable(),
  validity: z.string().nullable(),
  subtotal: z.number().finite().nonnegative(),
  allowed: action.nullable(),
  previous: z.string().nullable(),
  recommendation: z.string().nullable(),
  version: z.string(),
  event: z.number().int().nonnegative(),
});
const call = async (args: Record<string, string | number>) => {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    name: "supplier_quote_review",
    args: Record<string, string | number>,
  ) => Promise<{ data: unknown; error: { code: string } | null }>;
  const response = await rpc("supplier_quote_review", args);
  if (response.error?.code === "PGRST202")
    throw new Error("Lead review awaits backend activation.");
  if (response.error)
    throw new Error(
      "Review unavailable. Refresh and check access, the original and quote validity.",
    );
  return response.data;
};
export function QuoteDecision({ quote, actorId }: { quote: Offer; actorId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Review selection
      </Button>
      {open && (
        <DialogContent>
          <DialogTitle>
            {quote.quotation_number} · {quote.vendor?.name}
          </DialogTitle>
          <DialogDescription>
            {quote.rfq?.rfq_number} · Review the linked original and compare offers before deciding.
            Final confirmation requires separate Purchase and Finance leads.
          </DialogDescription>
          <Review quote={quote} actorId={actorId} close={() => setOpen(false)} />
        </DialogContent>
      )}
    </Dialog>
  );
}
function Review({ quote, actorId, close }: { quote: Offer; actorId: string; close: () => void }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["supplier-review", actorId, quote.id],
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => schema.parse(await call({ p_id: quote.id })),
  });
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: async (decision: string) => {
      const s = query.data;
      if (!s?.allowed || s.allowed !== s.stage || !reason.trim())
        throw new Error("Check the current decision and reason.");
      const saved = await call({
        p_id: quote.id,
        p_action: decision,
        p_expected: s.event,
        p_version: s.version,
        p_reason: reason.trim(),
      });
      if (
        !z.object({ quote: z.literal(quote.id), saved: z.literal(decision) }).safeParse(saved)
          .success
      )
        throw new Error("Decision not verified. Refresh before retrying.");
    },
    onSuccess: (_, decision) => {
      toast.success(
        (
          {
            PUR: "Purchase approved. Awaiting Finance.",
            FIN: "Quotation confirmed",
            RECOMMEND: "Recommendation recorded",
            REJECT: "Quotation rejected",
          } as Record<string, string>
        )[decision],
      );
      void client.invalidateQueries({ queryKey: ["quotations"] });
      close();
    },
  });
  if (query.isFetching) return <p>Checking approval route…</p>;
  if (query.error || !query.data)
    return <p role="alert">{query.error?.message ?? "No review available"}</p>;
  const s = query.data;
  if (s.vendor !== quote.vendor_id || s.rfq !== quote.rfq_id)
    return <p role="alert">Supplier or RFQ changed. Refresh the register.</p>;
  return (
    <>
      <p className="font-medium">{stages[s.stage]}</p>
      <p>
        Original v{s.revision} · Line subtotal {s.currency} {s.subtotal}
      </p>
      <p>
        Payment terms · {s.terms || "Unspecified"} · Valid until {s.validity || "Unspecified"}
      </p>
      {s.recommendation && <p>Recommendation · {s.recommendation}</p>}
      {s.stage === "FIN" && <p>Purchase lead · {s.previous}</p>}
      {s.allowed === s.stage ? (
        <>
          <Textarea
            aria-label="Decision reason"
            placeholder="Reason for this decision"
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              disabled={!reason.trim() || save.isPending || save.isError}
              onClick={() => save.mutate(s.stage)}
            >
              {s.stage === "RECOMMEND" ? "Recommend supplier" : "Approve"}
            </Button>
            <Button
              variant="outline"
              disabled={!reason.trim() || save.isPending || save.isError}
              onClick={() => save.mutate("REJECT")}
            >
              Reject quote
            </Button>
          </div>
          {save.error && <p role="alert">{save.error.message}</p>}
        </>
      ) : (
        <p>Awaiting an authorized reviewer.</p>
      )}
    </>
  );
}
