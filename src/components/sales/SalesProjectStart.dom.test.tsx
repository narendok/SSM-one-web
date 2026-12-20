/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SalesProjectStart } from "./SalesProjectStart";

const { read, start } = vi.hoisted(() => ({ read: vi.fn(), start: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ params, children }: { params: { projectId: string }; children: import("react").ReactNode }) =>
    <a href={"/projects/" + params.projectId}>{children}</a>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-project-start.functions", () => ({
  readSalesProjectStartEligibility: read,
  readSalesDirectPilotReadiness: async () => true,
  startSalesResearchProject: start,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderStart() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SalesProjectStart
        actorId="sales-user"
        baseline={{ id: "baseline-one", baseline_number: "BASELINE-01" }}
        departments={[{ id: "engineering", name: "Engineering" }]}
      />
    </QueryClientProvider>,
  );
}

it("requires a department, notes and confirmation and retries with the same request key", async () => {
  read.mockResolvedValue(true);
  start.mockRejectedValueOnce(new Error("Retry this decision.")).mockResolvedValue("project-one");
  const user = userEvent.setup();
  renderStart();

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
  await user.click(await screen.findByRole("button", { name: "Retry start" }));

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
