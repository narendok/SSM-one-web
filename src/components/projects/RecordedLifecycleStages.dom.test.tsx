/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordedLifecycleStages } from "./RecordedLifecycleStages";

const { stageRead, dependencyRead } = vi.hoisted(() => ({
  stageRead: vi.fn(),
  dependencyRead: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: stageRead,
        in: dependencyRead,
      }),
    }),
  },
}));
vi.mock("@tanstack/react-router", () => ({ useLocation: () => "" }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-stage-work.functions", () => ({
  readProjectStageWorkAvailability: async () => false,
  listMyProjectStageReviewIds: async () => [],
  listProjectStageHandovers: async () => [],
  advanceProjectStageWork: vi.fn(),
}));
vi.mock("@/components/PermissionGate", () => ({ PermissionGate: () => null }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const design = {
  id: "design",
  status: "in_progress",
  lifecycle_template_version: 2,
  stage: { stage_code: "DESIGN", title: "Design", sort_order: 20 },
  owner: { display_name: "Engineering Lead" },
  predecessor_record_id: "scope",
};
const scope = {
  id: "scope",
  status: "completed",
  stage: { stage_code: "SCOPE", title: "Scope", sort_order: 10 },
};

function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RecordedLifecycleStages actorId="employee" projectId="project" />
    </QueryClientProvider>,
  );
}

it("orders actual records and shows recorded assignments and only visible predecessors", async () => {
  stageRead.mockResolvedValue({ data: [design, scope], error: null });
  dependencyRead.mockResolvedValue({
    data: [
      { project_stage_record_id: "design", predecessor_stage_record_id: "scope" },
      { project_stage_record_id: "design", predecessor_stage_record_id: "hidden-id" },
    ],
    error: null,
  });
  mount();

  expect(await screen.findByText("Engineering Lead")).toBeTruthy();
  const list = await screen.findByRole("list", { name: "Predecessor stages" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  expect(within(list).getByText("SCOPE · Scope · completed")).toBeTruthy();
  expect(within(list).getByText("Linked predecessor details unavailable")).toBeTruthy();
  expect(screen.queryByText("hidden-id")).toBeNull();
  expect(stageRead).toHaveBeenCalledWith("project_id", "project");
  expect(dependencyRead).toHaveBeenCalledWith("project_stage_record_id", ["scope", "design"]);
});

it("preserves visible stage records when dependency access fails", async () => {
  stageRead.mockResolvedValue({ data: [scope], error: null });
  dependencyRead.mockResolvedValue({ data: null, error: { message: "denied" } });
  mount();
  expect(await screen.findByText("Linked stage dependencies could not be loaded.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "SCOPE · Scope" })).toBeTruthy();
});
