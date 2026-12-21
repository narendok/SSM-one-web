import type { RevisionParameter } from "@/lib/revision-parameter";

export function RevisionParameterLabel({ row }: { row: RevisionParameter }) {
  return (
    <>
      <span>{row.id}</span>
      {row.question && <span className="block break-words">{row.question}</span>}
      {row.unit && <span className="block text-xs text-muted-foreground">Unit · {row.unit}</span>}
    </>
  );
}
