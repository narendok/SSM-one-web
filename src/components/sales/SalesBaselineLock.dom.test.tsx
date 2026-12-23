/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SalesBaselineLock } from "./SalesBaselineLock";

const { read, lock } = vi.hoisted(() => ({ read: vi.fn(), lock: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-client-baseline.functions", () => ({
  readSignedBaselineRequirements: read,
  lockSignedBaseline: lock,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("confirms the displayed requirement and source revision before submitting", async () => {
  read.mockResolvedValue([
    { requirement_id: "requirement", revision_number: 3, baseline_id: null, blockers: [] },
  ]);
  lock.mockResolvedValue("baseline");
  const queryClient = new QueryClient();
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={queryClient}>
      <SalesBaselineLock
        actorId="sales"
        opportunityId="opportunity"
        versionId="signed-specification"
        requirements={[
          {
            id: "requirement",
            requirement_number: "REQ-01",
            title: "Controller",
            current_revision: 3,
          },
        ]}
      />
    </QueryClientProvider>,
  );

  const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Lock baseline" });
  expect(button.disabled).toBe(true);
  await user.click(screen.getByRole("checkbox"));
  await user.click(button);
  expect(lock).toHaveBeenCalledWith({
    data: {
      requirementId: "requirement",
      requirementRevision: 3,
      versionId: "signed-specification",
      requestKey: expect.any(String),
    },
  });
  expect((await screen.findByRole("status")).textContent).toBe("Baseline locked");
  expect(queryClient.getQueryData(["sales-baseline-lock", "sales", "opportunity", "signed-specification"])).toEqual([
    expect.objectContaining({ baseline_id: "baseline" }),
  ]);
});

it("shows backend blockers and withholds baseline lock while conditions remain", async () => {
  read.mockResolvedValue([
    {
      requirement_id: "requirement",
      revision_number: 3,
      baseline_id: null,
      blockers: [
        "Client sign-off is pending for this revision.",
        "HARDWARE: review conditions or risks still need resolution.",
      ],
    },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SalesBaselineLock
        actorId="sales"
        opportunityId="opportunity"
        versionId="signed-specification"
        requirements={[
          {
            id: "requirement",
            requirement_number: "REQ-01",
            title: "Controller",
            current_revision: 3,
          },
        ]}
      />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("Client sign-off is pending for this revision.")).toBeTruthy();
  expect(
    screen.getByText("HARDWARE: review conditions or risks still need resolution."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Lock baseline" })).toBeNull();
  expect(lock).not.toHaveBeenCalled();
});

it("shows only current blockers and lock receipts without granting lock actions in feasibility", async () => {
  read.mockResolvedValue([
    { requirement_id: "a", revision_number: 2, baseline_id: null, blockers: ["Old blocker"] },
    { requirement_id: "b", revision_number: 3, baseline_id: null, blockers: ["FW: resolve risk"] },
    { requirement_id: "c", revision_number: 3, baseline_id: "locked", blockers: [] },
    { requirement_id: "d", revision_number: 3, baseline_id: null, blockers: [] },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SalesBaselineLock readOnly actorId="sales" opportunityId="op" versionId="v3"
        requirements={["a", "b", "c", "d"].map(id => ({id, title:id, requirement_number:id, current_revision:3}))} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("FW: resolve risk")).toBeTruthy();
  expect(screen.queryByText("Old blocker")).toBeNull();
  expect(screen.getByText(/checks unverified/)).toBeTruthy();
  expect(screen.getByText("Baseline locked")).toBeTruthy();
  expect(screen.getByText(/Review and lock in Customer inputs/)).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(lock).not.toHaveBeenCalled();
});
