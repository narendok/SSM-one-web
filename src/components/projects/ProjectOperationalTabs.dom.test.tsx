/** @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectOperationalTab, ProjectRequirementContext } from "./ProjectOperationalTabs";

const order = vi.fn();
const maybeSingle = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle }), order, maybeSingle }), order }),
    }),
  },
}));

function renderOperationalInputs(kind: "design" | "research" | "registers" = "design", onOpenFiles?: () => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { queryClient, ...render(<QueryClientProvider client={queryClient}><ProjectOperationalTab projectId="project-123" kind={kind} onOpenFiles={onOpenFiles} /></QueryClientProvider>) };
}

afterEach(() => {
  cleanup();
  order.mockReset();
  maybeSingle.mockReset();
});

describe("ProjectOperationalTab design-input reads", () => {
  it("keeps the count unresolved while a design-input read is pending", () => {
    let resolveRead: (value: { data: unknown[]; error: null }) => void = () => undefined;
    order.mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));

    renderOperationalInputs();

    expect(screen.getAllByText("Loading visible records…")).toHaveLength(2);
    expect(screen.queryByText("0 recorded")).toBeNull();
    expect(screen.queryByText("No controlled design inputs recorded.")).toBeNull();

    resolveRead({ data: [], error: null });
  });

  it("shows a failed initial read without an empty count or empty-state message, then retries successfully", async () => {
    const user = userEvent.setup();
    order.mockRejectedValueOnce(new Error("Read unavailable")).mockResolvedValueOnce({ data: [{
      id: "input-1", input_code: "DI-001", category: "CUSTOMER", description: "Approved customer dimension", status: "OPEN",
    }], error: null });

    renderOperationalInputs();

    expect((await screen.findByRole("alert")).textContent).toContain("These records could not be loaded. Read unavailable");
    expect(screen.getByText("Records unavailable")).toBeTruthy();
    expect(screen.queryByText("No controlled design inputs recorded.")).toBeNull();
    expect(screen.queryByText("0 recorded")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(screen.getAllByText("Approved customer dimension").length).toBeGreaterThan(0));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("1 recorded")).toBeTruthy();
  });

  it("keeps cached design inputs visible when a refresh fails", async () => {
    order.mockResolvedValueOnce({ data: [{
      id: "input-1", input_code: "DI-001", category: "CUSTOMER", description: "Manual design note", status: "OPEN",
    }], error: null }).mockRejectedValueOnce(new Error("Refresh unavailable"));

    const { queryClient } = renderOperationalInputs();
    expect((await screen.findAllByText("Manual design note")).length).toBeGreaterThan(0);

    await queryClient.invalidateQueries({ queryKey: ["project_design_inputs", "project-123"] });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Refresh unavailable"));
    expect(screen.getAllByText("Manual design note").length).toBeGreaterThan(0);
    expect(screen.getByText("1 recorded · refresh failed")).toBeTruthy();
  });

  it("settles a rejected research read into an unavailable state with Retry", async () => {
    order.mockRejectedValueOnce({ message: "infinite recursion detected in policy" });

    renderOperationalInputs("research");

    expect((await screen.findByRole("alert")).textContent).toContain("These records could not be loaded. infinite recursion detected in policy");
    expect(screen.getByText("Records unavailable")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText("Loading visible records…")).toBeNull();
    expect(screen.queryByText("0 recorded")).toBeNull();
    expect(screen.queryByText("No research or proof-of-concept records yet.")).toBeNull();
  });

  it("shows engineering revision and status as recorded facts with a current-project Files action", async () => {
    const openFiles = vi.fn();
    const user = userEvent.setup();
    order.mockResolvedValueOnce({ data: [{
      id: "register-1", reference_code: "DVP-001", register_type: "DVP_R", title: "Thermal validation plan", status: "IN_REVIEW", revision: "B", drive_node_id: "drive-1", updated_at: "2026-10-11T00:00:00.000Z",
    }], error: null });

    renderOperationalInputs("registers", openFiles);

    expect(await screen.findByText("Recorded revision B")).toBeTruthy();
    expect(screen.getByText("Recorded status: IN_REVIEW")).toBeTruthy();
    expect(screen.getByText("Updated 2026-10-11")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open project files" }));
    expect(openFiles).toHaveBeenCalledOnce();
  });
});

describe("ProjectRequirementContext", () => {
  it("keeps a missing linked baseline distinct from an absent project baseline", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><ProjectRequirementContext projectId="project-123" baselineId="baseline-123" /></QueryClientProvider>);

    expect(await screen.findByText("The linked requirement baseline is not currently accessible.")).toBeTruthy();
    expect(screen.queryByText("No requirement baseline is linked to this project.")).toBeNull();
  });
});
it("keeps the project handover pinned after the source requirement changes", async () => {
  maybeSingle.mockResolvedValueOnce({
    data: {
      baseline_number: "BASE-01",
      revision_number: 1,
      status: "approved",
      requirement_snapshot: { source_revision_number: 2, master_specification_version_number: 3, requirement_number: "REQ-01", title: "Approved tracker", requirement_data: { guidedParameters: [{ id: "INT-0001", value: "Approved 12 V" }] } },
      requirement: { requirement_number: "REQ-01", title: "Renamed tracker", current_revision: 7 },
    },
    error: null,
  }).mockResolvedValueOnce({ data: null, error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProjectRequirementContext projectId="project-123" baselineId="baseline-01" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Pinned requirement revision 2 · Master Specification revision 3")).toBeTruthy();
  expect(screen.getByText("REQ-01 · Approved tracker")).toBeTruthy();
  expect(screen.getByText("Approved 12 V")).toBeTruthy();
  expect(screen.queryByText(/Renamed tracker|current revision 7/)).toBeNull();
});
