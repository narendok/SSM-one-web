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
    { requirement_id: "requirement", revision_number: 3, baseline_id: null },
  ]);
  lock.mockResolvedValue("baseline");
  const user = userEvent.setup();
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
});
