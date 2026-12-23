/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectApprovedBaseline } from "./ProjectApprovedBaseline";

const access = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({permission, children}: {permission:string; children:React.ReactNode}) =>
    permission === "sales.view" && access.allowed ? children : null,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({to, search, children}: {to:string; search:{fromProject:string}; children:React.ReactNode}) =>
    <a href={to + "?fromProject=" + search.fromProject}>{children}</a>,
}));
const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-approved-baseline.functions", () => ({
  readProjectApprovedBaselineSource: read,
}));
afterEach(cleanup);

it.each([true, false])("shows signed PRS and scopes Sales navigation to permission %s", async (allowed) => {
  access.allowed = allowed;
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
    signed_scope: { requirementSummary: "Signed controller requirements", exclusions: "No harness", interfaces:" ", internalNote:"Private" },
    signed_parameters: [{ id: "INT-0001", value: "12 V" }, { id: "INT-0047", question: "Pinned question", unit: "mV", value: "24000" }],
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProjectApprovedBaseline actorId="engineer" projectId="project" />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("SPEC-01 · revision 2")).toBeTruthy();
  const link = screen.queryByRole("link", {name: "Open Sales opportunity"});
  if (allowed) expect(link?.getAttribute("href")).toBe("/sales/enquiries?fromProject=project");
  else expect(link).toBeNull();
  await user.click(screen.getByText("Signed PRS scope"));
  expect(screen.getByText("Signed controller requirements")).toBeTruthy();
  expect(screen.getByText("No harness")).toBeTruthy();
  expect(screen.queryByText("Private")).toBeNull();
  expect(screen.queryByText("Interfaces")).toBeNull();
  await user.click(screen.getByText("Signed PRS parameters"));
  expect(screen.getByRole("rowheader", { name: "INT-0001" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByText("Pinned question")).toBeTruthy();
  expect(screen.getByText("Unit · mV")).toBeTruthy();
  expect(screen.queryByText("What is the nominal voltage?")).toBeNull();
});
