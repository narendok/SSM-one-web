import { useState } from "react";

type Order = { currency: string; tax_amount: number; total_amount: number };
const fields = ["Prior invoiced tax", "Prior invoiced total", "Current invoice tax", "Current invoice total"];

export function compareInvoiceTotals(order: Order, values: string[], final: boolean) {
  const amounts = [String(order.tax_amount), String(order.total_amount), ...values];
  if (amounts.length !== 6 || amounts.some(v => !/^\d+(?:\.\d+)?$/.test(v) || v.length > 40))
    return ["Enter all amounts, including zero for no prior invoices."];
  const scale = Math.max(...amounts.map(v => v.split(".")[1]?.length ?? 0));
  const [tax, total, oldTax, oldTotal, newTax, newTotal] = amounts.map(v => {
    const [whole, fraction = ""] = v.split(".");
    return BigInt(whole + fraction.padEnd(scale, "0"));
  });
  if (tax > total || oldTax > oldTotal || newTax > newTotal || newTotal === BigInt(0))
    return ["Check the tax and tax-inclusive totals. The current invoice total must be positive."];
  const display = (amount: bigint) => {
    const digits = amount.toString().padStart(scale + 1, "0");
    return order.currency + " " + (scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits);
  };
  const variances = [
    ["Tax", oldTax + newTax - tax],
    ["Before tax", oldTotal - oldTax + newTotal - newTax - (total - tax)],
    ["Total", oldTotal + newTotal - total],
  ] as const;
  return variances.map(([label, delta]) => {
    if (delta > BigInt(0)) return label + " exceeds PO by " + display(delta);
    if (delta === BigInt(0)) return label + " equals PO amount";
    return label + (final ? " below PO by " : " remaining on PO: ") + display(-delta);
  });
}

export function InvoiceTaxReview({ order }: { order: Order }) {
  const [values, setValues] = useState(["", "", "", ""]);
  const [final, setFinal] = useState(false);
  return <details className="rounded-md border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Invoice tax and totals · {order.currency}</summary>
    <p className="my-2">PO tax {order.tax_amount} · PO total {order.total_amount}. Enter only this PO’s share of each invoice. Totals include tax. Exclude the current bill from prior invoices.</p>
    <div className="grid gap-2 md:grid-cols-2">
      {fields.map((label, index) => <label key={label}>{label}
        <input className="block w-full rounded border bg-background p-2" inputMode="decimal" maxLength={40}
          value={values[index]} onChange={event => {
            const next = [...values];
            next[index] = event.target.value;
            setValues(next);
          }} />
      </label>)}
    </div>
    <label className="my-3 flex items-center gap-2"><input type="checkbox" checked={final}
      onChange={event => setFinal(event.target.checked)} />Final invoice for this PO</label>
    <div role="status">{compareInvoiceTotals(order, values, final).map(message =>
      <p key={message} className={/exceeds|below PO/.test(message) ? "font-medium text-destructive" : ""}>{message}</p>)}</div>
    <p className="mt-2 text-muted-foreground">Temporary comparison before policy rounding. Check line-level GST, adjustments and authorized exceptions separately. No invoice or payment is posted.</p>
  </details>;
}
