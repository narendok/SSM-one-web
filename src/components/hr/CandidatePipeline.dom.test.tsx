/** @vitest-environment jsdom */
import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CandidatePipeline } from "./CandidatePipeline";
import { fetchRecruitmentSnapshot } from "@/lib/hr";

vi.mock("./CandidateJourneyDialog", () => ({ CandidateJourneyDialog: () => null }));
vi.mock("./StartEmployeeOnboardingDialog", () => ({ StartEmployeeOnboardingDialog: () => null }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/hr.functions", () => ({
  getCandidateResumeUrl: vi.fn(),
  updateApplicationPipeline: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select(fields: string, options: { count: string }) {
        expect(options.count).toBe("exact");
        if (table === "hr_applications") {
          expect(fields).toContain("college:confirmed_profile->>college");
          expect(fields).toContain("domain:confirmed_profile->>domain");
          expect(fields).not.toContain("parsed_resume");
        }
        return this;
      },
      order() {
        return this;
      },
      eq() {
        return this;
      },
      range(start: number) {
        const id = String(start);
        const row =
          table === "hr_applications"
            ? {
                id,
                stage: start === 2 ? "rejected" : "interview",
                status: start === 2 ? "rejected" : "active",
                submitted_at: "2025-01-01",
                posting: { id: "role", title: "Developer" },
                candidate: {
                  full_name: ["Ana", "Ben", "Cara"][start],
                  college: start === 1 ? "City College" : null,
                  domain: "Embedded",
                },
              }
            : table === "hr_interview_rounds"
              ? {
                  id,
                  application_id: id,
                  status: start === 0 ? "completed" : "scheduled",
                  scheduled_for: "2020-01-01T00:00:00Z",
                  title: "Technical",
                }
              : null;
        return { data: row ? [row] : [], count: row ? 3 : 0, error: null };
      },
    }),
  },
}));
it("combines confirmed profile search, stage, status and outstanding interview review across pages", async () => {
  const data = await fetchRecruitmentSnapshot();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CandidatePipeline {...data} interviewers={[]} openingId="role" onOpeningChange={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(screen.getByText("3 of 3 applications")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Past interviews awaiting review"));
  expect(screen.getByText("Ben")).toBeTruthy();
  expect(screen.queryByText("Ana")).toBeNull();
  expect(screen.queryByText("Cara")).toBeNull();
  fireEvent.click(screen.getByText("Clear applicant filters"));
  fireEvent.change(screen.getByLabelText("Search applicants"), {
    target: { value: "  CITY embedded ben " },
  });
  expect(screen.getByText("1 of 3 applications")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Filter by status/), { target: { value: "rejected" } });
  expect(screen.getByText("No applicants match these filters.")).toBeTruthy();
  fireEvent.click(screen.getByText("Clear applicant filters"));
  fireEvent.change(screen.getByLabelText(/Filter by stage/), { target: { value: "rejected" } });
  expect(screen.getByText("Cara")).toBeTruthy();
  expect(screen.queryByText("Ben")).toBeNull();
});
