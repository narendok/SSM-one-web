/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { CreatePostingDialog } from "./RecruitmentDialogs";
import type { HrJobRequisition } from "@/lib/hr";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hr.functions", () => ({ createJobPosting: vi.fn(), createJobRequisition: vi.fn() }));

const originalScroll = HTMLElement.prototype.scrollIntoView;
beforeAll(() => { HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterAll(() => { HTMLElement.prototype.scrollIntoView = originalScroll; });
afterEach(cleanup);

it("updates source defaults and preserves manual text when switching requisitions", async () => {
  const requisitions: HrJobRequisition[] = ["Engineering", "Operations"].map((name) => ({
    id: name, department_id: name, title: name + " associate", requisition_code: null,
    employment_type: "Full-time", work_mode: "On-site", location: name + " office",
    status: "approved", created_by: null, hiring_manager_user_id: null, job_profile_id: null,
    headcount: 1, target_start_date: null, created_at: "2026-09-26",
  }));
  render(<CreatePostingDialog open onOpenChange={vi.fn()} onSubmitted={vi.fn()} requisitions={requisitions}
    departments={requisitions.map(({ id }) => ({ id, name: id, code: null }))} />);
  const choose = async (name: string) => {
    fireEvent.click(screen.getAllByRole("combobox")[0]);
    fireEvent.click(await screen.findByRole("option", { name }));
  };

  await choose("Engineering associate");
  expect(screen.getByDisplayValue("engineering-associate")).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue("Engineering associate"), { target: { value: "Custom public title" } });
  await choose("Operations associate");
  expect(screen.getByDisplayValue("Custom public title")).toBeTruthy();
  expect(screen.getByDisplayValue("operations-associate")).toBeTruthy();
  expect(screen.getByDisplayValue("Operations office")).toBeTruthy();
  const department = screen.getByRole<HTMLButtonElement>("combobox", { name: "Department" });
  expect(department.disabled).toBe(true);
  expect(department.textContent).toBe("Operations");
});
