/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Project } from "@/lib/projects";
import { ProjectBomReview } from "./ProjectBomReview";

const { submit, read } = vi.hoisted(() => ({ submit: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/project-bom-procurement-review.functions", () => ({ submitProjectBomProcurementReview: submit, readProjectBomProcurementReview: read }));
vi.mock("@/lib/project-bom-procurement-review", async (original) => ({
  ...await original<typeof import("@/lib/project-bom-procurement-review")>(),
  procurementReviewContractState: { deployed: true, submitDisabledReason: "" },
}));
vi.mock("@/lib/project-bom.functions", () => ({
  fetchProjectBoms: async () => [{ id: "saved-bom", bom_number: "BOM-01", revision: "B" }],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) },
}));
vi.mock("@/components/procurement/ProcurementReviewQueue", () => ({ ProcurementReviewQueue: () => null }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: import("react").ReactNode }) => <a href="/bom">{children}</a>,
}));
afterEach(cleanup);

it("retries the same Procurement review without changing its revision or request key", async () => {
  read.mockResolvedValue({ id: "review" });
  submit.mockRejectedValueOnce(new Error("Response unavailable")).mockResolvedValueOnce({ request_id: "review" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProjectBomReview project={{ id: "project", code: "P1", name: "Tracker" } as Project} />
    </QueryClientProvider>,
  );
  await screen.findByRole("option", { name: /BOM-01.*revision B/ });
  fireEvent.change(screen.getByRole("combobox", { name: /BOM revision for review/ }), { target: { value: "saved-bom" } });
  fireEvent.click(screen.getByRole("button", { name: "Add new part" }));
  for (const [placeholder, value] of [
    ["e.g. R12", "U1"], ["Manual quantity", "2"], ["Proposed MPN", "PART-77"],
    ["Proposed part description", "Controller"],
  ]) {
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Submit for Procurement review" }));
  await screen.findByText("Response unavailable");
  expect((screen.getByRole("combobox", { name: /BOM revision for review/ }) as HTMLSelectElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Retry same review request" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("review request recorded"));
  await waitFor(() => expect(read).toHaveBeenCalledWith({ data: { requestId: "review" } }));
  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(submit.mock.calls[0][0].data).toMatchObject({
    projectId: "project", projectBomId: "saved-bom", expectedBomRevision: "B",
    requestKey: expect.any(String),
    rows: [{ kind: "new", mpn: "PART-77", referenceDesignators: "U1", quantity: 2 }],
  });
});
