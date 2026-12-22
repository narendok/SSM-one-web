/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SkillBaselineCard } from "./SkillBaselineCard";

const fetchRows = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hr", () => ({ fetchSkillBaselines: fetchRows }));
afterEach(cleanup);

it("retries a failed read and filters the supervised roster by employee code", async () => {
  fetchRows.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce([
    { id: "1", employee: { display_name: "Priya", employee_code: "HR-01" }, recorded_at: "2026-09-10" },
  ]);
  render(<QueryClientProvider client={new QueryClient()}><SkillBaselineCard /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Retry"));
  expect(await screen.findByText(/Priya/)).toBeTruthy();
  expect(screen.getByText(/Supervised trainee/)).toBeTruthy();
  const input = screen.getByLabelText("Find a skill record");
  fireEvent.change(input, { target: { value: "unknown" } });
  expect(screen.queryByText(/Priya/)).toBeNull();
  fireEvent.change(input, { target: { value: "hr-01" } });
  expect(screen.getByText(/Priya/)).toBeTruthy();
});
