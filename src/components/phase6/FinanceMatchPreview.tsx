import { useState } from "react";
import { Button } from "@/components/ui/button";

export function FinanceMatchPreview() {
  const [price, setPrice] = useState("");
  const [tax, setTax] = useState("");
  const [precision, setPrecision] = useState("2");
  const [result, setResult] = useState<string | null>(null);
  const valid = price.trim() !== "" && tax.trim() !== "" &&
    /^\d+(\.\d+)?$/.test(price.trim()) && Number.isFinite(Number(price)) &&
    /^\d+(\.\d+)?$/.test(tax.trim()) && Number.isFinite(Number(tax)) &&
    /^[0-8]$/.test(precision);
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
    <Button disabled={!valid} onClick={() => setResult(
      "Price allowance " + Number(price).toFixed(Number(precision)) +
      " · Tax allowance " + Number(tax).toFixed(Number(precision))
    )}>Preview allowances</Button>
    {result && <p role="status">{result}</p>}
  </section>;
}
