import { expect, it, vi } from "vitest";
import { submitInterviewFeedback } from "./hr.functions";
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (handler: unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

function fixture(status = "scheduled", userId = "assigned", strengths = "Clear reasoning") {
  const result = vi.fn().mockResolvedValue({ data: { id: "round", status: "completed" } });
  const update = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: result,
  };
  const rounds = {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: { id: "round", interviewer_user_id: "assigned", status },
        }),
      }),
    }),
    update: vi.fn(() => update),
  };
  const saved = vi.fn().mockResolvedValue({ data: { id: "feedback" } });
  const change = { eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), maybeSingle: saved };
  const feedback = { insert: vi.fn(() => change), update: vi.fn(() => change) };
  const audit = { insert: vi.fn().mockResolvedValue({ error: null }) };
  const tables = {
    hr_interview_rounds: rounds,
    hr_interview_feedback: feedback,
    activity_log: audit,
  };
  const supabase = {
    from: (name: keyof typeof tables) => tables[name],
    rpc: async () => ({ data: false }),
  };
  const submit = (previous: {id:string;submitted_at:string|null}|null = null) =>
    Reflect.apply(submitInterviewFeedback, undefined, [
      {
        context: { userId, supabase },
        data: { roundId: "round", strengths, previous },
      },
    ]);
  return { submit, change, saved, feedback, rounds, update, result, audit };
}

it("pins the original interviewer and status, then audits completion without the feedback text", async () => {
  const row = fixture();
  expect(await row.submit()).toEqual({ id: "feedback", completed: true, auditConfirmed: true });
  expect(row.update.eq).toHaveBeenCalledWith("status", "scheduled");
  expect(row.update.eq).toHaveBeenCalledWith("interviewer_user_id", "assigned");
  expect(JSON.stringify(row.audit.insert.mock.calls)).not.toContain("Clear reasoning");
});
it.each(["cancelled", "canceled"])("rejects a %s interview before writing", async (status) => {
  const row = fixture(status);
  await expect(row.submit()).rejects.toThrow(/cancelled/);
  expect(row.feedback.insert).not.toHaveBeenCalled();
});
it("rejects empty or unauthorized feedback", async () => {
  for (const row of [fixture("scheduled", "other"), fixture("scheduled", "assigned", "  ")]) {
    await expect(row.submit()).rejects.toThrow();
    expect(row.feedback.insert).not.toHaveBeenCalled();
  }
});
it.each([null, { id: "round", status: "scheduled" }, { id: "other", status: "completed" }])(
  "reports unconfirmed completion without repeating feedback %#",
  async (data) => {
    const row = fixture();
    row.result.mockResolvedValueOnce({ data });
    expect(await row.submit()).toMatchObject({ completed: false, auditConfirmed: true });
    expect(row.feedback.insert).toHaveBeenCalledTimes(1);
  },
);
it("reports both post-save failures", async () => {
  const row = fixture();
  row.result.mockRejectedValueOnce(new Error("offline"));
  row.audit.insert.mockResolvedValueOnce({ error: { message: "denied" } });
  expect(await row.submit()).toEqual({ id: "feedback", completed: false, auditConfirmed: false });
  expect(row.feedback.insert).toHaveBeenCalledTimes(1);
});
it("retains completed rounds on feedback edits", async () => {
  const row = fixture("completed");
  expect(await row.submit()).toMatchObject({ completed: true });
  expect(row.rounds.update).not.toHaveBeenCalled();
});

it("matches the actor, round and original submission before editing",async()=>{
  const row=fixture("completed");
  await row.submit({id:"feedback",submitted_at:"2026-09-20T10:00:00Z"});
  expect(row.feedback.insert).not.toHaveBeenCalled();
  expect(row.change.eq.mock.calls).toEqual([["id","feedback"],["round_id","round"],["interviewer_user_id","assigned"],["submitted_at","2026-09-20T10:00:00Z"]]);
});
it("does not complete or audit a stale edit or concurrent first submission",async()=>{
  for(const editing of [true,false]){
    const row=fixture();
    row.saved.mockResolvedValueOnce(editing?{data:null}:{error:{code:"23505"}});
    await expect(row.submit(editing?{id:"feedback",submitted_at:null}:null)).rejects.toThrow(/Reload/);
    if(editing) expect(row.change.is).toHaveBeenCalledWith("submitted_at",null);
    expect(row.rounds.update).not.toHaveBeenCalled();
    expect(row.audit.insert).not.toHaveBeenCalled();
  }
});
