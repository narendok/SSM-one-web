/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ClientBaselineReviews } from "./ClientBaselineReviews";

const { read, sign, discuss } = vi.hoisted(() => ({ discuss: vi.fn(), read: vi.fn(), sign: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-client-baseline.functions", () => ({
  discussSalesBaseline: discuss,
  issueSalesBaselineReview: vi.fn(),
  replySalesBaseline: vi.fn(),
  readSalesBaselineReview: vi.fn(),
  readClientBaselineReviews: read,
  signClientBaselineReview: sign,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("displays the issued scope and signs the rendered review and revision together", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  const signedAt = "2026-10-19T00:00:00Z";

  read.mockResolvedValue([
    {
      id: "review-one",
      specification_version_id: "specification-revision-one",
      specification_reference: "MASTER-001 · revision 1",
      review_scope: { schedule: "Internal timing", volumes: "Internal forecast", guidedParameters: [{ id: "INT-0047", value: "12 V", question: "Voltage at sign-off?", unit: "V" }] },
      signed_at: null,
    },
  ]);
  sign.mockResolvedValue(signedAt);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );

  const signButton = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Sign this revision",
  });
  expect(signButton.disabled).toBe(true);
  expect(screen.getByText("Voltage at sign-off?")).toBeTruthy();
  expect(screen.queryByText("Internal timing")).toBeNull();
  expect(screen.queryByText("Internal forecast")).toBeNull();
  expect(screen.queryByText("Preview client scope")).toBeNull();
  await user.click(screen.getByRole("button", { name: "DVP preview" }));
  expect(screen.getByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByText("Unit · V")).toBeTruthy();
  await user.click(screen.getByRole("checkbox"));
  await user.click(signButton);
  expect(sign).toHaveBeenCalledWith({
    data: { reviewId: "review-one", versionId: "specification-revision-one" },
  });
  expect((await screen.findByRole("status")).textContent).toMatch(/Signed on/);
  expect(client.getQueryData(["client-baseline-reviews", "client-one"])).toEqual([
    expect.objectContaining({ id: "review-one", signed_at: signedAt }),
  ]);
  expect(read).toHaveBeenCalledTimes(1);
});

it("requires fresh confirmation when an issued revision changes", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  const review = {
    id: "review-one",
    specification_version_id: "version-one",
    specification_reference: "MASTER-001 · revision 1",
    review_scope: { guidedParameters: [{ id: "INT-0001", value: "12 V" }] },
    signed_at: null,
  };
  read.mockResolvedValue([review]);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Sign this revision" });
  await user.click(screen.getByRole("checkbox"));
  client.setQueryData(["client-baseline-reviews", "client-one"], [{
    ...review, specification_version_id: "version-two", specification_reference: "MASTER-001 · revision 2",
  }]);
  await screen.findByText(/I approve the selected scope for MASTER-001 · revision 2/);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign this revision" }).disabled).toBe(true);
  expect(sign).not.toHaveBeenCalled();
});

it("recovers the issued review after a failed read without submitting a signature", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  read.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce([{
    id: "review-one",
    specification_version_id: "version-one",
    specification_reference: "MASTER-001 · revision 1",
    review_scope: { guidedParameters: [{ id: "INT-0001", value: "12 V" }] },
    signed_at: null,
  }]);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Retry loading reviews" }));
  expect(await screen.findByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign this revision" }).disabled).toBe(true);
  expect(sign).not.toHaveBeenCalled();
});

it("keeps row questions across PRS and DVP, resets consent and copies only the flagged scope", async () => {
  const user = userEvent.setup();
  const client = new QueryClient();
  read.mockResolvedValue([{
    id: "r1", specification_version_id: "v2", specification_reference: "MASTER-012 · revision 2",
    review_scope: { guidedParameters: [
      { id:"INT-0047", question:"Voltage?", value:"24 V", unit:"V" },
      { id:"INT-0012", question:"Region?", value:"India" },
    ] }, signed_at: null,
  }]);
  render(<QueryClientProvider client={client}><ClientBaselineReviews actorId="client-one" /></QueryClientProvider>);
  const consent = await screen.findByRole<HTMLInputElement>("checkbox");
  await user.click(consent);
  await user.click(screen.getByRole("button", {name:"Discuss INT-0047"}));
  await user.type(screen.getByLabelText("Question for INT-0047"), "Can we use 12 V?");
  await user.click(screen.getByRole("button", {name:"DVP preview"}));
  expect(consent.disabled).toBe(true);
  expect(consent.checked).toBe(false);
  const submit = screen.getByRole<HTMLButtonElement>("button", {name:"Sign this revision"});
  await user.click(submit);
  expect(sign).not.toHaveBeenCalled();
  await user.click(screen.getByText("Copy questions"));
  expect(await navigator.clipboard.readText()).toBe("MASTER-012 · revision 2\nINT-0047 · Voltage? · 24 V · Unit: V · Can we use 12 V?");
  await user.click(screen.getByRole("button", {name:"Clear question for INT-0047"}));
  expect(consent.disabled).toBe(false);
  expect(submit.disabled).toBe(true);
  expect(screen.queryByLabelText("Discussion summary")).toBeNull();
});

it("sends and resolves the exact issued row before allowing revision consent", async () => {
  const user = userEvent.setup();
  const client = new QueryClient();
  const review = { id:"review", specification_version_id:"version", specification_reference:"Spec 1",
    review_scope:{guidedParameters:[{id:"INT-0047", value:"24 V"}]}, signed_at:null, discussions:[] };
  read.mockResolvedValue([review]);
  const item = {id:"key", parameter:"INT-0047", note:"Why 24 V?", resolvedAt:null};
  discuss.mockResolvedValueOnce([item]).mockResolvedValueOnce([{...item,resolvedAt:"2026-01-01"}]);
  render(<QueryClientProvider client={client}><ClientBaselineReviews actorId="client" /></QueryClientProvider>);
  await user.click(await screen.findByLabelText("Discuss INT-0047"));
  await user.type(screen.getByLabelText("Question for INT-0047"), item.note);
  await user.click(screen.getByText("Send to Sales"));
  const resolve = await screen.findByText("Mark resolved");
  expect(discuss).toHaveBeenCalledWith({data:{reviewId:"review",versionId:"version",key:expect.any(String),parameter:item.parameter,note:item.note}});
  expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
  await user.click(resolve);
  expect(await screen.findByText("Resolved · Why 24 V?")).toBeTruthy();
  expect(discuss).toHaveBeenLastCalledWith({data:{reviewId:"review",versionId:"version",key:"key",parameter:item.parameter,note:null}});
  expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(false);
  expect(sign).not.toHaveBeenCalled();
});

it("shows a Sales answer only on the addressed question and preserves client resolution authority", async () => {
  const { SalesBaselineReview } = await import("./SalesBaselineReview");
  const api = await import("@/lib/sales-client-baseline.functions");
  const user = userEvent.setup();
  const client = new QueryClient();
  const item = { id:"q1", parameter:"INT-0047", note:"Confirm voltage", resolvedAt:null };
  const answered = {...item,reply:"24 V nominal"};
  const status = (question: typeof item) => ({ recipients:[], reviews:[
    {id:"r1",contact_name:"Customer A",discussions:[question]},
    {id:"r2",contact_name:"Customer B",discussions:[{...item,id:"q2"}]},
  ] });
  (api.readSalesBaselineReview as any).mockResolvedValueOnce(status(item)).mockResolvedValue(status(answered));
  (api.replySalesBaseline as any).mockResolvedValue([answered]);
  const view = render(<QueryClientProvider client={client}><SalesBaselineReview actorId="sales" versionId="v1" /></QueryClientProvider>);
  const field = await screen.findByLabelText("Reply to Customer A · INT-0047");
  await user.type(field, "24 V nominal");
  await user.click(screen.getAllByText("Send reply")[0]);
  expect(api.replySalesBaseline).toHaveBeenCalledWith({data:{reviewId:"r1",questionId:"q1",versionId:"v1",reply:"24 V nominal"}});
  expect(await screen.findByText("Sales · 24 V nominal")).toBeTruthy();
  expect(screen.getByLabelText("Reply to Customer B · INT-0047")).toBeTruthy();
  view.unmount();
  const review = {id:"r1",specification_version_id:"v1",specification_reference:"Spec 1",signed_at:null,
    review_scope:{guidedParameters:[{id:item.parameter,value:"24 V"}]}, discussions:[item]};
  read.mockResolvedValueOnce([review]).mockResolvedValue([{...review,discussions:[answered]}]);
  render(<QueryClientProvider client={client}><ClientBaselineReviews actorId="client" /></QueryClientProvider>);
  await user.click(await screen.findByText("Refresh replies"));
  expect(await screen.findByText("Sales · 24 V nominal")).toBeTruthy();
  expect(screen.getByText("Mark resolved")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("checkbox").disabled).toBe(true);
});
