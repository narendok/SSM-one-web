import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Tables } from "@/integrations/supabase/types";

type Line = Pick<
  Tables<"quotation_items">,
  "quantity" | "unit_price" | "mpn" | "description" | "lead_time_days" | "moq"
>;
export type Offer = Pick<
  Tables<"quotations">,
  | "id"
  | "rfq_id"
  | "quotation_number"
  | "vendor_id"
  | "currency"
  | "status"
  | "lead_time_days"
  | "payment_terms"
  | "valid_until"
  | "quoted_at"
  | "source_file_path"
> & {
  vendor: { name: string } | null;
  rfq: { rfq_number: string } | null;
  items: Line[];
};

function money(amount: number, currency: string) {
  if (!currency || !Number.isFinite(amount)) return "Unavailable";
  return (
    currency +
    " " +
    amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 8 })
  );
}
export function subtotal(q: Offer) {
  if (
    !q.items?.length ||
    q.items.some(
      (l) =>
        !Number.isFinite(l.quantity) ||
        l.quantity <= 0 ||
        !Number.isFinite(l.unit_price) ||
        l.unit_price < 0,
    )
  )
    return "Unavailable";
  return money(
    q.items.reduce((sum, l) => sum + l.quantity * l.unit_price, 0),
    q.currency,
  );
}
const days = (value: number | null) => (value == null ? "Unspecified" : value + " days");
export function QuoteComparison({
  rfq,
  quotes,
  onClose,
}: {
  rfq: {
    id: string;
    rfq_number: string;
    vendors?: { vendor_id: string; vendor?: { name: string } | null }[];
  };
  quotes: Offer[];
  onClose: () => void;
}) {
  const offers = quotes.filter((q) => q.rfq_id === rfq.id);
  const pending =
    rfq.vendors?.filter((v) => !offers.some((q) => q.vendor_id === v.vendor_id)) ?? [];
  const parts = new Map<string, string>();
  function partKey(q: Offer, line: Line, i: number) {
    return line.mpn?.trim() ? "mpn:" + line.mpn.trim() : q.id + ":" + i;
  }
  const groups = offers.map((q) => {
    const entries = new Map<string, Line[]>();
    q.items.forEach((line, i) => {
      const key = partKey(q, line, i);
      parts.set(key, line.mpn?.trim() || line.description || "Unidentified item");
      const group = entries.get(key) ?? [];
      group.push(line);
      entries.set(key, group);
    });
    return entries;
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-6xl max-h-[90vh] overflow-auto">
        <DialogTitle>Compare quotes · {rfq.rfq_number}</DialogTitle>
        <DialogDescription>
          Review supplier terms and line subtotals. Match by exact part number. Items without a part
          number are shown separately.
        </DialogDescription>
        {pending.length > 0 && (
          <p className="text-sm">
            No visible quote from{" "}
            {pending.map((v) => v.vendor?.name ?? "Unnamed supplier").join(", ")}
          </p>
        )}
        {!offers.length ? (
          <p>No quotations available for this RFQ.</p>
        ) : (
          <>
            {new Set(offers.map((q) => q.currency)).size > 1 && (
              <p role="alert">Mixed currencies. No exchange rate applied.</p>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  {offers.map((q) => (
                    <TableHead key={q.id} className="min-w-52">
                      {q.vendor?.name ?? "Unknown supplier"} · {q.quotation_number}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {(
                  [
                    "Status",
                    "Original",
                    "Quoted on",
                    "Valid until",
                    "Lead time",
                    "Payment terms",
                    "Line subtotal",
                  ] as const
                ).map((field) => (
                  <TableRow key={field}>
                    <TableCell className="font-medium">{field}</TableCell>
                    {offers.map((q) => (
                      <TableCell key={q.id}>
                        {{
                          Status: q.status,
                          Original: q.source_file_path ? "File linked" : "No file linked",
                          "Quoted on": q.quoted_at,
                          "Valid until": q.valid_until,
                          "Lead time": days(q.lead_time_days),
                          "Payment terms": q.payment_terms,
                          "Line subtotal": subtotal(q),
                        }[field] || "—"}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {Array.from(parts, ([key, title]) => (
                  <TableRow key={key}>
                    <TableCell className="font-medium">{title}</TableCell>
                    {offers.map((q, i) => (
                      <TableCell key={q.id}>
                        {groups[i].get(key)?.map((line, j) => (
                          <div key={j} className="whitespace-normal py-1">
                            {line.description !== title && <div>{line.description}</div>}
                            <div>
                              {line.quantity} × {money(line.unit_price, q.currency)}
                            </div>
                            <div className="text-muted-foreground">
                              MOQ {line.moq ?? "—"} ·{" "}
                              {days(line.lead_time_days ?? q.lead_time_days)}
                            </div>
                          </div>
                        )) ?? "—"}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
