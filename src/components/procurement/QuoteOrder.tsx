import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { subtotal, type Offer } from "./QuoteComparison";

export function QuoteOrder({ quote }: { quote: Offer }) {
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState("");
  const [tax, setTax] = useState("");
  const qc = useQueryClient();
  const valid =
    z.string().date().safeParse(due).success &&
    /^\d+(\.\d{1,2})?$/.test(tax) &&
    Number.isFinite(Number(tax));
  const save = useMutation({
    mutationFn: async () => {
      const call = supabase.rpc.bind(supabase) as unknown as (
        name: "draft_supplier_order",
        args: { p_quote: string; p_due: string; p_tax: number },
      ) => Promise<{ data: unknown; error: { code: string; message: string } | null }>;
      const { data, error } = await call("draft_supplier_order", {
        p_quote: quote.id,
        p_due: due,
        p_tax: Number(tax),
      });
      if (error?.code === "PGRST202") throw new Error("Quote orders await backend activation.");
      if (error?.message === "Controlled PO numbering unavailable")
        throw new Error("Check the approved PO numbering settings.");
      if (error?.message === "Order already exists with different terms")
        throw new Error("An order already exists with different terms. Check Purchase orders.");
      const id = z.string().uuid().safeParse(data);
      if (error || !id.success)
        throw new Error(
          "Check lead approvals, supplier, quote validity and line details before retrying.",
        );
      const order = await supabase
        .from("purchase_orders")
        .select("id,po_number,vendor_id,currency,original_delivery_date,tax_amount,status")
        .eq("id", id.data)
        .single();
      const row = order.data;
      if (
        order.error ||
        !row ||
        row.id !== id.data ||
        row.vendor_id !== quote.vendor_id ||
        row.currency !== quote.currency ||
        row.original_delivery_date !== due ||
        Number(row.tax_amount) !== Number(tax)
      )
        throw new Error("Order could not be verified. Check Purchase orders before retrying.");
      return row;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["purchase_orders"] });
      setOpen(false);
    },
  });
  if (save.data)
    return (
      <Link
        className="text-primary underline"
        to="/procurement/orders"
        search={{ order: save.data.id }}
      >
        {save.data.po_number} · {save.data.status}
      </Link>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!save.isPending) setOpen(v);
      }}
    >
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Draft PO
      </Button>
      <DialogContent>
        <DialogTitle>Draft purchase order · {quote.quotation_number}</DialogTitle>
        <DialogDescription>
          {quote.vendor?.name} · {quote.rfq?.rfq_number}. Full approved quote, locked quantities and
          prices. Purchase lead release is separate.
        </DialogDescription>
        <p>Line subtotal · {subtotal(quote)}</p>
        <p>Payment terms · {quote.payment_terms || "Unspecified"}</p>
        <label>
          Expected delivery
          <Input
            type="date"
            value={due}
            disabled={save.isPending}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
        <label>
          Tax amount ({quote.currency})
          <Input
            type="number"
            min="0"
            step="0.01"
            value={tax}
            disabled={save.isPending}
            onChange={(e) => setTax(e.target.value)}
          />
        </label>
        {save.error && <p role="alert">{save.error.message}</p>}
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          Create draft
        </Button>
      </DialogContent>
    </Dialog>
  );
}
