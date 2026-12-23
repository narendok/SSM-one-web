/** @vitest-environment jsdom */
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { cleanup,screen,fireEvent,render } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import { InterviewFeedbackEditor } from "./InterviewFeedbackEditor";
const state=vi.hoisted(()=>({read:vi.fn(),eq:vi.fn(),save:vi.fn()}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:"me"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({select:()=>({
  eq:state.eq.mockReturnThis(),abortSignal:vi.fn().mockReturnThis(),maybeSingle:state.read,
})})}}));
afterEach(()=>{cleanup();vi.resetAllMocks()});
const row={id:"entry",round_id:"round",interviewer_user_id:"me",submitted_at:"2026-09-10T10:00:00Z",
  strengths:"Design",concerns:"Timing",rating:3,recommendation:"mixed"};
function show(data:unknown) {
  state.read.mockResolvedValue({data});
  render(<QueryClientProvider client={new QueryClient()}>
    <InterviewFeedbackEditor title="Technical" roundId="round" busy={false} save={state.save}/>
  </QueryClientProvider>);
}
it("preserves written evidence when only the score changes",async()=>{
  show(row);
  fireEvent.change(await screen.findByLabelText("Rating"),{target:{value:"4"}});
  fireEvent.click(screen.getByText("Save feedback"));
  expect(state.eq.mock.calls).toEqual([["round_id","round"],["interviewer_user_id","me"]]);
  const [form,previous]=state.save.mock.calls[0];
  expect(Object.fromEntries(form.entries())).toEqual({rating:"4",recommendation:"mixed",strengths:"Design",concerns:"Timing"});
  expect(previous).toEqual({id:"entry",submitted_at:row.submitted_at});
});
it("starts a fresh review only after the successful empty read",async()=>{
  show(null);
  fireEvent.change(await screen.findByLabelText("Concerns"),{target:{value:"Precision"}});
  fireEvent.click(screen.getByText("Save feedback"));
  expect(state.save.mock.calls[0][1]).toBeNull();
});
it("does not render another interviewer’s feedback",async()=>{
  show({...row,interviewer_user_id:"other"});
  await screen.findByRole("alert");
  expect(screen.queryByDisplayValue("Design")).toBeNull();
  expect(screen.queryByText("Save feedback")).toBeNull();
});
