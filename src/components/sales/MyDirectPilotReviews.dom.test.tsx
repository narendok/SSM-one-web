/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { MyDirectPilotReviews } from "./MyDirectPilotReviews";

const { read, record } = vi.hoisted(() => ({ read: vi.fn(), record: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-project-start.functions", () => ({
  listMyDirectPilotReviews: read,
  recordMyDirectPilotReview: record,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("requires confirmation and records evidence only for the displayed baseline and department", async () => {
  read.mockResolvedValue([
    {
      baseline_id: "baseline",
      baseline_number: "BASE-01",
      department_id: "hardware",
      department_name: "Hardware",
      requirement_title: "Controller",
      reviewed_at: null,
    },
  ]);
  record.mockResolvedValue({ saved: true });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MyDirectPilotReviews actorId="assigned-reviewer" />
    </QueryClientProvider>,
  );

  const button = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Record Direct Pilot decision",
  });
  await user.type(screen.getByLabelText("Evidence reference"), "TEST-01");
  await user.type(
    screen.getByLabelText("Why Research/POC can be skipped"),
    "Reuse verified prior hardware design.",
  );
  expect(button.disabled).toBe(true);
  await user.click(screen.getByRole("checkbox"));
  await user.click(button);
  expect(record).toHaveBeenCalledWith({
    data: {
      baselineId: "baseline",
      departmentId: "hardware",
      evidenceReference: "TEST-01",
      justification: "Reuse verified prior hardware design.",
    },
  });
  expect((await screen.findByRole("status")).textContent).toBe("Direct Pilot decision recorded");
});
