import {z} from "zod";
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal(""));
export const feasibilityScheduleDraftSchema = z.object({
  phaseStart: date, phaseFinish: date, start: date, finish: date,
  tasks: z.array(z.object({id:z.string().min(1).max(40),start:date,finish:date,dependsOn:z.string().max(1000),durationDays:z.string().regex(/^\d{0,5}$/).optional()})).max(250),
});
export type FeasibilityScheduleDraft = z.infer<typeof feasibilityScheduleDraftSchema>;
export function scheduleDraftKey(actorId: string, opportunityId: string, revisionId: string) {
  return ["ssm", "feasibility-schedule-draft", actorId, opportunityId, revisionId].join(":");
}
export function readScheduleDraft(storage: Pick<Storage, "getItem">, key: string) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const result = feasibilityScheduleDraftSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch { return null; }
}
