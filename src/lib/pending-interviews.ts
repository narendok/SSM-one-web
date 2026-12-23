export const terminalHiringStatuses = new Set(["hired", "rejected", "withdrawn"]);

export function pendingRounds<T extends {
  application_id: string; scheduled_for: string | null; status: string
}>(applications: {id:string; stage:string; status:string}[], interviews:T[], now:number) {
  const active = new Set(applications.filter(app => !terminalHiringStatuses.has(app.status) &&
    !terminalHiringStatuses.has(app.stage)).map(app => app.id));
  const rounds = new Map<string,T>();
  for (const round of interviews) {
    if (!active.has(round.application_id) || round.status !== "scheduled" ||
        !round.scheduled_for || !(Date.parse(round.scheduled_for) < now)) continue;
    const previous = rounds.get(round.application_id);
    if (!previous?.scheduled_for || Date.parse(previous.scheduled_for) > Date.parse(round.scheduled_for))
      rounds.set(round.application_id, round);
  }
  return rounds;
}
