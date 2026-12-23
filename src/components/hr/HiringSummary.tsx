import type { HrApplication } from "@/lib/hr";

const stages = ["applied", "screening", "assessment", "interview", "offer", "hired", "rejected", "withdrawn"] as const;

export function HiringSummary({ applications }: { applications: HrApplication[] }) {
  const counts = new Map<string, number>();
  for (const application of applications) counts.set(application.stage, (counts.get(application.stage) ?? 0) + 1);
  const unknown = [...counts].filter(([stage]) => !stages.some(s => s === stage));
  return <section className="space-y-2 rounded-lg border p-3" aria-label="Hiring stage summary">
    <h3 className="font-medium">Hiring stage summary</h3>
    <p className="text-sm text-muted-foreground">{applications.length} applications in the selected opening scope · All stages, before search filters</p>
    {applications.length === 0 && <p>No applications in this opening scope yet.</p>}
    <div className="flex flex-wrap gap-2">
      {[...stages.map(stage => [stage, counts.get(stage) ?? 0] as const), ...unknown].map(([stage, count]) =>
        <span key={stage} className="rounded border px-2 py-1 text-sm">{stage} · {count}</span>)}
    </div>
  </section>;
}
