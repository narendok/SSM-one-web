/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps, ReactNode } from "react";
import { StartEmployeeOnboardingDialog } from "./StartEmployeeOnboardingDialog";

const { launch } = vi.hoisted(() => ({ launch: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({ useServerFn: () => launch }));
vi.mock("@/lib/hr.functions", () => ({ launchEmployeeOnboarding: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: { to: string; search: { onboarding: string }; children: ReactNode }) =>
    <a href={`${to}?onboarding=${search.onboarding}`}>{children}</a>,
}));

beforeEach(() => vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
}));

afterEach(() => {
  cleanup();
  launch.mockReset();
  vi.unstubAllGlobals();
});

it("opens the saved onboarding while reporting a pending invitation accurately", async () => {
  const application = {
    id: "application-1",
    candidate: { full_name: "New Hire", email: "hire@example.test" },
  } as NonNullable<ComponentProps<typeof StartEmployeeOnboardingDialog>["application"]>;
  launch.mockResolvedValue({ onboardingId: "onboarding-1", invitationStatus: "pending", existing: false });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StartEmployeeOnboardingDialog application={application} plans={[]} reportingManagers={[{ user_id: "manager-1", display_name: "Department Manager", official_email: null }]} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );

  fireEvent.change(screen.getByLabelText("Reporting manager"), { target: { value: "manager-1" } });
  const form = screen.getByRole("button", { name: "Create and invite" }).closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);

  const link = await screen.findByRole("link", { name: "Open onboarding" });
  expect(link.getAttribute("href")).toBe("/hr/onboarding?onboarding=onboarding-1");
  expect(screen.getByText(/invitation or account link is pending/)).toBeTruthy();
  expect(launch).toHaveBeenCalledExactlyOnceWith({
    data: expect.objectContaining({ applicationId: "application-1", officialEmail: "hire@example.test", reportingManagerUserId: "manager-1" }),
  });
});