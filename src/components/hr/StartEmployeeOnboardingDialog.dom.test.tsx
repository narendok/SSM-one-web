/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps, ReactNode } from "react";
import { StartEmployeeOnboardingDialog } from "./StartEmployeeOnboardingDialog";

const originalScroll = HTMLElement.prototype.scrollIntoView;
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
  HTMLElement.prototype.scrollIntoView = originalScroll;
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
it("previews the applicable department checklist and submits its plan ID", async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const application: NonNullable<ComponentProps<typeof StartEmployeeOnboardingDialog>["application"]> = {
    id: "app", stage: "hired", status: "hired", submitted_at: "2026-09-26", cover_letter: null,
    candidate: null, posting: { id: "posting", title: "Engineer", slug: "engineer", department_id: "engineering" },
  };
  const plan = {
    id: "engineering-plan", name: "Engineering plan", description: null, is_active: true,
    department_id: "engineering",
    items: [{ id: "step", title: "Issue equipment", description: null, owner_kind: "manager", due_offset_days: 2, is_required: true, sort_order: 1 }],
  };
  launch.mockResolvedValue({ onboardingId: "onboarding", invitationStatus: "pending", existing: false });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StartEmployeeOnboardingDialog application={application} plans={[
        plan, { ...plan, id: "finance-plan", name: "Finance plan", department_id: "finance" },
        { ...plan, id: "inactive-plan", name: "Inactive plan", is_active: false },
      ]} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("combobox", { name: "Onboarding plan" }));
  expect(screen.queryByRole("option", { name: "Finance plan" })).toBeNull();
  expect(screen.queryByRole("option", { name: "Inactive plan" })).toBeNull();
  fireEvent.click(await screen.findByRole("option", { name: "Engineering plan" }));
  expect(screen.getByText("Checklist preview (1 step)")).toBeTruthy();
  expect(screen.getByText("Issue equipment · manager · day 2 · required")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Official email"), { target: { value: "hire@example.test" } });
  fireEvent.submit(screen.getByRole("button", { name: "Create and invite" }).closest("form")!);
  await screen.findByRole("link", { name: "Open onboarding" });
  expect(launch).toHaveBeenCalledExactlyOnceWith({ data: expect.objectContaining({ planId: "engineering-plan" }) });
});
