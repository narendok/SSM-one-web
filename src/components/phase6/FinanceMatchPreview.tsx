import { useState } from "react";
import { Button } from "@/components/ui/button";

function scaled(value: string, width: number): bigint {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(width, "0"));
}
function compareAmounts(po:string, invoice:string, price:string, approvedTax:string, invoiceTax:string, tax:string, precision:number) {
  const values = [po, invoice, price, approvedTax, invoiceTax, tax];
  const width = Math.max(precision, ...values.map(v => (v.split(".")[1] || "").length));
  const divisor = 10n ** BigInt(width - precision);
  const rounded = (n: bigint) => (n + divisor / 2n) / divisor;
  const [p,i,a,t,u,limit] = values.map(v => scaled(v,width));
  const diff = rounded(u) - rounded(t);
  return rounded(i) > rounded(p+a) || (diff < 0n ? -diff : diff) > limit;
}

export function FinanceMatchPreview() {
  const [price, setPrice] = useState("");
  const [tax, setTax] = useState("");
  const [precision, setPrecision] = useState("2");
  const [result, setResult] = useState<string | null>(null);
  const [po, setPo] = useState("");
  const [invoice, setInvoice] = useState("");
  const [poTax, setPoTax] = useState("");
  const [invoiceTax, setInvoiceTax] = useState("");
  const valid = price.length <= 40 && tax.length <= 40 && price.trim() !== "" && tax.trim() !== "" &&
    /^\d+(\.\d+)?$/.test(price.trim()) && Number.isFinite(Number(price)) &&
    /^\d+(\.\d+)?$/.test(tax.trim()) && Number.isFinite(Number(tax)) &&
    /^[0-8]$/.test(precision);
  const comparable = [po, invoice, poTax, invoiceTax].every(v => v.length <= 40 && /^\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v)));
  const needsReview = valid && comparable && compareAmounts(po, invoice, price, poTax, invoiceTax, tax, Number(precision));
  return <section className="space-y-3 rounded-lg border p-4">
    <h2 className="font-semibold">Invoice tolerance preview</h2>
    <p>Preview proposed currency allowances. Values entered here do not publish a policy.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {[["Unit price allowance", price, setPrice], ["Tax allowance", tax, setTax],
        ["Decimal places", precision, setPrecision]].map(([label, value, setter]) =>
        <label key={String(label)} className="text-sm">{String(label)}
          <input className="block w-full rounded border bg-background p-2" value={String(value)}
            onChange={event => { (setter as (v: string) => void)(event.target.value); setResult(null); }} />
        </label>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      {([{label:"PO unit price",value:po,set:setPo},{label:"Invoice unit price",value:invoice,set:setInvoice},
        {label:"Approved tax",value:poTax,set:setPoTax},{label:"Invoice tax",value:invoiceTax,set:setInvoiceTax}]).map(field =>
        <label key={field.label}>{field.label}
          <input className="block w-full rounded border bg-background p-2" value={field.value}
            onChange={event => {field.set(event.target.value); setResult(null);}} />
        </label>)}
    </div>
    {(!valid || !comparable) && <p className="text-sm text-muted-foreground">Enter nonnegative decimal amounts (up to 40 characters each) and a precision from 0 to 8.</p>}
    <Button disabled={!valid || !comparable} onClick={() => setResult(
      "Price allowance " + Number(price).toFixed(Number(precision)) +
      " · Tax allowance " + Number(tax).toFixed(Number(precision)) +
      " · " + (needsReview ? "Review required" : "Within proposed allowances")
    )}>Compare amounts</Button>
    {result && <p role="status">{result}</p>}
  </section>;
}
