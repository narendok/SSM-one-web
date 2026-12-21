/** @vitest-environment jsdom */
import { afterEach, it, vi, expect } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationCenter } from "./NotificationCenter";
const state = vi.hoisted(() => ({ actor: "a", error: false, mismatch: false, denied: false }));
const id = "00000000-0000-4000-8000-000000000001";
vi.mock("@/hooks/useAuth", () => ({useAuth: () => ({ user: { id: state.actor } })}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({to,search,children,onClick}: any) => <a href={to+"?inspection="+search.inspection} onClick={(event) => {event.preventDefault();onClick();}}>{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {
  from: () => {
    let actor = "", limit = 0;
    const query = { select: () => query, eq: (_: string, a: string) => {actor=a;return query;},
      order: () => query, limit: (n: number) => {limit=n;return query;},
      abortSignal: async () => ({error: state.error, data: Array.from({length:Math.min(limit,9)},(_,i)=>({
        id:String(i),title:actor+" alert "+i,created_at:"2026-09-01",is_read:false,
        target_entity_type:"incoming_inspection",target_entity_id:id,
        target_url:"/quality/incoming?inspection="+(state.mismatch ? "other" : id),
      }))}) };
    return query;
  },
  rpc: (name:string) => name==="get_notification_inbox_state"
    ? {abortSignal:async()=>({data:{unread_count:9}})} : Promise.resolve({error:state.denied}),
}}));
afterEach(()=>{cleanup();Object.assign(state,{actor:"a",error:false,mismatch:false,denied:false});});
function mount(){
  const client = new QueryClient();
  const page = () => <QueryClientProvider client={client}><NotificationCenter /></QueryClientProvider>;
  const view = render(page());
  fireEvent.click(screen.getByRole("button",{name:/Notifications/}));
  return () => view.rerender(page());
}
it("opens the exact inspection, loads older alerts and resets across actors", async()=>{
  const refresh = mount();
  expect((await screen.findByText("a alert 0")).closest("a")?.getAttribute("href")).toBe("/quality/incoming?inspection="+id);
  expect(screen.queryByText("a alert 8")).toBeNull();
  fireEvent.click(screen.getByText("Show older notifications"));
  await screen.findByText("a alert 8");
  state.actor="b"; refresh();
  expect(screen.queryByText("a alert 8")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Notifications/}));
  await screen.findByText("b alert 0");
  expect(screen.queryByText("b alert 8")).toBeNull();
});
it("keeps a mismatched target inert and reports read failures",async()=>{
  state.mismatch=true;state.denied=true;mount();
  const item=await screen.findByText("a alert 0");
  expect(item.closest("a")).toBeNull();
  fireEvent.click(item);
  await screen.findByText(/Read status could not/);
});
it("retries an unavailable inbox without claiming it is empty",async()=>{
  state.error=true;mount();
  await screen.findByText(/Inbox unavailable/);
  expect(screen.queryByText(/caught up/)).toBeNull();
  state.error=false;fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("a alert 0");
});
