import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { fetchSkillBaselines } from "@/lib/hr";

export function SkillBaselineCard() {
  const [search, setSearch] = useState("");
  const query = useQuery({ queryKey: ["hr_skill_baselines"], queryFn: fetchSkillBaselines, retry: false });
  const term = search.trim().toLowerCase();
  const rows = query.data?.filter(({ employee }) =>
    !term || [employee?.display_name, employee?.employee_code].some(value => value?.toLowerCase().includes(term)));
  return <Card>
    <CardHeader>
      <CardTitle>Skill matrix · HLPL/F/HR/03</CardTitle>
      <CardDescription>Initial supervision records only. Independent station work requires practical sign-off by both the line lead and QA lead.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {query.isError ? <div role="alert">Skill records unavailable. <Button variant="outline" size="sm" onClick={() => query.refetch()}>Retry</Button></div>
        : query.isPending ? <p>Loading skill records…</p>
        : <>
          <Input aria-label="Find a skill record" placeholder="Search employee name or code" value={search} onChange={event => setSearch(event.target.value)} />
          <ul className="max-h-64 divide-y overflow-y-auto">
            {rows?.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span>{row.employee?.display_name || "Employee"} · {row.employee?.employee_code || "Code unavailable"}</span>
              <span>Supervised trainee · {new Date(row.recorded_at).toLocaleDateString()}</span>
            </li>)}
          </ul>
          {!rows?.length && <p>{term ? "No matching employees." : "No visible skill baselines."}</p>}
        </>}
    </CardContent>
  </Card>;
}
