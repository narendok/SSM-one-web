/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DraftEnquiryEditor } from "./DraftEnquiryEditor";
import type { SalesEnquiry } from "@/lib/sales";

const revise = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => revise }));
vi.mock("@/lib/sales.functions", () => ({ reviseDraftEnquiry: {} }));
afterEach(() => { cleanup(); revise.mockReset(); });
const enquiry = { id: "00000000-0000-4000-8000-000000000001", updated_at: "2026-10-20T00:00:00Z",
  requirement_summary: "Customer notes\n\nSelected Master Parameters (1):\nINT-0012: Original" } as SalesEnquiry;
function open(onSaved = vi.fn()) {
  render(<QueryClientProvider client={new QueryClient()}><DraftEnquiryEditor enquiry={enquiry}
    policy={{ revision: 0, groups: [1, 2, 3, 4, 5, 6, 7] }} onClose={vi.fn()} onSaved={onSaved} /></QueryClientProvider>);
  return onSaved;
}
it("saves changes to the same draft revision", async () => {
  revise.mockResolvedValue({ activityConfirmed: true });
  const saved = open();
  fireEvent.change(screen.getByRole("textbox", { name: "Requirement summary" }), {
    target: { value: enquiry.requirement_summary.replace("Original", "Reviewed") },
  });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(revise).toHaveBeenCalledWith({ data: { enquiryId: enquiry.id, updatedAt: enquiry.updated_at,
    requirementSummary: enquiry.requirement_summary.replace("Original", "Reviewed") } });
});
it("retains the draft and requires reconciliation after an unconfirmed save", async () => {
  revise.mockRejectedValue(new Error("Unavailable"));
  open();
  fireEvent.change(screen.getByRole("textbox", { name: "Requirement summary" }), { target: { value: "Updated notes" } });
  fireEvent.click(screen.getByText("Save changes"));
  await screen.findByText("Refresh and close");
  expect((screen.getByRole("textbox", { name: "Requirement summary" }) as HTMLTextAreaElement).value).toBe("Updated notes");
  expect(revise).toHaveBeenCalledTimes(1);
});
it("restores selected rows into the wizard", () => {
  open();
  fireEvent.click(screen.getByText("Guided Requirement Wizard"));
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fireEvent.load(frame);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({
    rows: [{ id: "INT-0012", value: "Original", included: true }],
  }), window.location.origin);
});

it("saves an edited catalogue row while retaining surrounding notes", async () => {
  revise.mockResolvedValue({ activityConfirmed: true });
  open();
  const row = screen.getByRole("textbox", { name: "Review INT-0012" });
  fireEvent.change(row, { target: { value: "Reviewed" } });
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(revise).toHaveBeenCalledWith({ data: expect.objectContaining({
    requirementSummary: enquiry.requirement_summary.replace("Original", "Reviewed"),
  }) }));
});

it("keeps reviewed values when editing notes and preserves matching IDs in manual text", async () => {
  revise.mockResolvedValue({ activityConfirmed: true });
  open();
  const notes = screen.getByRole("textbox", { name: "Requirement summary" }) as HTMLTextAreaElement;
  fireEvent.change(notes, {target:{value:"INT-0012: historical note\n" + notes.value}});
  fireEvent.change(screen.getByLabelText("Review INT-0012"), {target:{value:"Reviewed"}});
  fireEvent.change(notes, {target:{value:notes.value.replace("Customer notes", "New notes")}});
  fireEvent.click(screen.getByText("Save changes"));
  await waitFor(() => expect(revise).toHaveBeenCalledWith({data:expect.objectContaining({
    requirementSummary:"INT-0012: historical note\nNew notes\n\nSelected Master Parameters (1):\nINT-0012: Reviewed",
  })}));
});

it("reopens a Sales demo draft and saves reviewed rows without a server write", async () => {
  const auth = await import("@/lib/demo-auth");
  const store = await import("@/lib/demo-enquiries");
  const { EnquiryDetail } = await import("./EnquiryDetail");
  const actor = auth.loginAsTestAccount(auth.DEPARTMENT_TEST_ACCOUNTS.find(account => account.id === "sales")!).user.id;
  try {
    const id = store.saveDemoEnquiry(actor, {...enquiry,status:"draft"});
    const saved = store.demoEnquiries(actor)[0];
    const refresh = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><EnquiryDetail actorId={actor} canEdit
      enquiry={saved} onLinked={refresh} onOpenChange={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(screen.getByText("Edit draft requirements"));
    fireEvent.change(await screen.findByLabelText("Review INT-0012"), {target:{value:"Updated"}});
    fireEvent.click(screen.getByText("Save changes"));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(store.demoEnquiries(actor)).toMatchObject([{id, requirement_summary:enquiry.requirement_summary.replace("Original","Updated")}]);
    expect(store.reviseDemoEnquiry(actor,saved,"stale")).toBe(false);
    expect(revise).not.toHaveBeenCalled();
  } finally { auth.clearStoredTestSession(); store.resetDemoEnquiries(); }
});

it("requires a fresh edit action after switching enquiry or losing permission", async () => {
  const auth = await import("@/lib/demo-auth");
  const store = await import("@/lib/demo-enquiries");
  const { EnquiryDetail } = await import("./EnquiryDetail");
  const actor = auth.loginAsTestAccount(auth.DEPARTMENT_TEST_ACCOUNTS.find(account => account.id === "sales")!).user.id;
  try {
    store.saveDemoEnquiry(actor, {...enquiry, status:"draft"});
    const saved = store.demoEnquiries(actor)[0];
    const client = new QueryClient();
    const detail = (id: string, canEdit = true) => <QueryClientProvider client={client}>
      <EnquiryDetail actorId={actor} canEdit={canEdit} enquiry={{...saved,id}} onOpenChange={vi.fn()} />
    </QueryClientProvider>;
    const view = render(detail(saved.id));
    fireEvent.click(screen.getByText("Edit draft requirements"));
    fireEvent.change(await screen.findByLabelText("Review INT-0012"), {target:{value:"Unsaved"}});
    const other = saved.id + "-second";
    view.rerender(detail(other));
    expect(screen.queryByText("Save changes")).toBeNull();
    fireEvent.click(screen.getByText("Edit draft requirements"));
    expect((await screen.findByLabelText("Review INT-0012") as HTMLInputElement).value).toBe("Original");
    view.rerender(detail(other, false));
    view.rerender(detail(other));
    expect(screen.getByText("Edit draft requirements")).toBeTruthy();
    expect(revise).not.toHaveBeenCalled();
  } finally { auth.clearStoredTestSession(); store.resetDemoEnquiries(); }
});
