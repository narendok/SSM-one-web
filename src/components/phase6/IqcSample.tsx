import { useState, type ReactNode } from "react";

export type IqcCounts = { inspected: number; defective: number };

export function IqcSample({ received, disabled, children }: {
  received?: number; disabled: boolean;
  children: (sample: IqcCounts | undefined, invalid: boolean) => ReactNode;
}) {
  const [checked, setChecked] = useState("");
  const [bad, setBad] = useState("");
  const entered = checked !== "" || bad !== "";
  const inspected = Number(checked);
  const defective = Number(bad);
  const valid = /^\d+$/.test(checked) && /^\d+$/.test(bad) && inspected > 0 &&
    inspected <= (received ?? 0) && defective <= inspected;
  const invalid = entered && !valid;
  return <>
    <fieldset disabled={disabled} className="space-y-1 text-xs">
      <legend>Measured units (optional)</legend>
      <div className="grid grid-cols-2 gap-2">
        <label>Inspected<input className="block w-full rounded border bg-background p-2" inputMode="numeric"
          maxLength={10} value={checked} onChange={event => setChecked(event.target.value)} /></label>
        <label>Defective<input className="block w-full rounded border bg-background p-2" inputMode="numeric"
          maxLength={10} value={bad} onChange={event => setBad(event.target.value)} /></label>
      </div>
      {invalid ? <p role="alert">Enter both whole counts. Inspect 1 to {received ?? 0} units and count each defective unit once, up to the sample size.</p>
        : <p>Leave both blank if unmeasured. Only final decisions count toward sample PPM.</p>}
    </fieldset>
    {children(valid ? { inspected, defective } : undefined, invalid)}
  </>;
}
