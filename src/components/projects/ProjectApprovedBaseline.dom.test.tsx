/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectApprovedBaseline } from "./ProjectApprovedBaseline";

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-approved-baseline.functions", () => ({
  readProjectApprovedBaselineSource: read,
}));
afterEach(cleanup);

it("shows the signed parameter values under the pinned PRS revision", async () => {
  read.mockResolvedValue({
    baseline_number: "BASE-01",
    requirement_revision: 1,
    specification_number: "SPEC-01",
    specification_revision: 2,
    opportunity_number: "OPP-01",
    enquiry_number: null,
    signed_at: "2026-10-23T00:00:00Z",
    started_at: "2026-10-24T00:00:00Z",
    start_decision: "RESEARCH_POC",
    workstreams: ["HARDWARE"],
    parameter_count: 2,
    signed_parameters: [{ id: "INT-0001", value: "12 V" }, { id: "INT-0047", question: "Pinned question", unit: "mV", value: "24000" }],
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProjectApprovedBaseline actorId="engineer" projectId="project" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("SPEC-01 · revision 2")).toBeTruthy();
  await user.click(screen.getByText("Signed PRS parameters"));
  expect(screen.getByRole("rowheader", { name: "INT-0001" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByText("Pinned question")).toBeTruthy();
  expect(screen.getByText("Unit · mV")).toBeTruthy();
  expect(screen.queryByText("What is the nominal voltage?")).toBeNull();
});
