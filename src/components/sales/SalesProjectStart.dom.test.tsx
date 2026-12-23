/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SalesProjectStart } from "./SalesProjectStart";

const { read, start, pilot } = vi.hoisted(() => ({ read: vi.fn(), start: vi.fn(), pilot: vi.fn(async () => true) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ params, children }: { params: { projectId: string }; children: import("react").ReactNode }) =>
    <a href={"/projects/" + params.projectId}>{children}</a>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-project-start.functions", () => ({
  readSalesProjectStartEligibility: read,
  readSalesDirectPilotReadiness: pilot,
  startSalesResearchProject: start,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderStart(client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <SalesProjectStart
        actorId="sales-user"
        baseline={{ id: "baseline-one", baseline_number: "BASELINE-01", revision_number: 4 }}
        requirementNumber="REQ-21"
        departments={[{ id: "engineering", name: "Engineering" }]}
      />
    </QueryClientProvider>,
  );
}

it("replays the same kickoff request when eligibility changes after a lost response", async () => {
  read.mockResolvedValue(true);
  start.mockRejectedValueOnce(new Error("Retry this decision.")).mockResolvedValue("project-one");
  const user = userEvent.setup();
  const client = new QueryClient();
  renderStart(client);

  await user.selectOptions(await screen.findByLabelText("Start path"), "DIRECT_PILOT");
  const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Start project" });
  expect(button.disabled).toBe(true);
  await user.selectOptions(screen.getByLabelText("Owning department"), "engineering");
  await user.type(
    screen.getByLabelText("Direct Pilot decision notes"),
    "Validate controller assumptions.",
  );
  await user.click(screen.getByRole("checkbox"));
  await user.click(button);
  await screen.findByRole("alert");
  await act(async () => {
    client.setQueryData(["sales-project-start", "sales-user", "baseline-one"], false);
    client.setQueryData(["sales-direct-pilot", "sales-user", "baseline-one"], false);
  });
  const retry = screen.getByRole<HTMLButtonElement>("button", { name: "Retry start" });
  expect(retry.disabled).toBe(false);
  await user.click(retry);

  const first = start.mock.calls[0]?.[0];
  expect(first.data).toMatchObject({
    baselineId: "baseline-one",
    departmentId: "engineering",
    decision: "DIRECT_PILOT",
    notes: "Validate controller assumptions.",
    requestKey: expect.any(String),
  });
  expect(start.mock.calls[1]?.[0]).toEqual(first);
  expect((await screen.findByRole("status")).textContent).toMatch(/project started/i);
  expect(screen.getByRole("link", { name: "Open project" }).getAttribute("href")).toBe("/projects/project-one");
});

it("requires confirmation again after the approved decision inputs change", async () => {
  read.mockResolvedValue(true);
  const user = userEvent.setup();
  renderStart();
  expect(await screen.findByText("REQ-21 · revision 4")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Owning department"), "engineering");
  const notes = screen.getByLabelText("Research/POC decision notes");
  await user.type(notes, "Review design");
  const confirm = screen.getByRole("checkbox");
  await user.click(confirm);
  const submit = screen.getByRole("button", {name:"Start project"});
  expect(submit).toHaveProperty("disabled", false);
  await user.type(notes, " changes");
  expect(submit).toHaveProperty("disabled", true);
  await user.click(confirm);
  await user.selectOptions(screen.getByLabelText("Owning department"), "");
  expect(confirm).toHaveProperty("checked", false);
  expect(start).not.toHaveBeenCalled();
});

it("withholds cached Direct Pilot access on a failed check and permits retry", async () => {
  read.mockResolvedValue(true);
  pilot.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue(true);
  const client = new QueryClient();
  client.setQueryData(["sales-direct-pilot", "sales-user", "baseline-one"], true);
  const user = userEvent.setup();
  renderStart(client);
  const retry = await screen.findByRole("button", { name: "Retry pilot check" });
  expect(screen.queryByLabelText("Start path")).toBeNull();
  await user.click(retry);
  expect(await screen.findByLabelText("Start path")).toBeTruthy();
  expect(start).not.toHaveBeenCalled();
});
