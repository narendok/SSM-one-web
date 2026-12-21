/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IntakeGroupPreview } from "./IntakeGroupPreview";

it("requires a group and previews only selected stable IDs without a submission bridge", () => {
  render(<QueryClientProvider client={new QueryClient()}><IntakeGroupPreview /></QueryClientProvider>);
  fireEvent.click(screen.getByText(/groups selected/));
  const boxes = screen.getAllByRole("checkbox");
  boxes.forEach((box) => fireEvent.click(box));
  const preview = screen.getByRole("button", { name: "Preview wizard" });
  expect(preview).toHaveProperty("disabled", true);
  fireEvent.click(boxes[5]);
  fireEvent.click(boxes[1]);
  fireEvent.click(preview);
  expect(screen.getByTitle("Sales intake preview").getAttribute("src"))
    .toBe("/auto-guided-requirement-wizard.html?previewGroups=2,6");
});

afterEach(cleanup);
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({
  data: [
    { revision: 3, base_revision: 2, group_ids: [2, 6], author_id: "other", rationale: "Pilot", reviewed_at: null, published_at: null },
    { revision: 2, base_revision: 0, group_ids: [1, 2], author_id: "other", rationale: "Initial", reviewed_at: "today", published_at: "today" },
  ],
}) } }));

it("compares each revision to its own base and preserves edits while inspecting history", async () => {
  render(<QueryClientProvider client={new QueryClient()}><IntakeGroupPreview actor="admin" /></QueryClientProvider>);
  fireEvent.click(screen.getByText(/groups selected/));
  await screen.findByText("Added · Production Batches");
  expect(screen.getByText("Removed · Vehicle & Power")).toBeTruthy();
  expect(screen.getByText("Changes from revision 0")).toBeTruthy();
  const boxes = screen.getAllByRole("checkbox");
  expect(boxes[6]).toHaveProperty("checked", false);
  fireEvent.click(boxes[0]);
  fireEvent.click(screen.getAllByRole("button", { name: "Preview revision" })[1]);
  expect(screen.getByTitle("Sales intake preview").getAttribute("src")).toContain("previewGroups=1,2");
  expect(boxes[0]).toHaveProperty("checked", false);
  expect(boxes[6]).toHaveProperty("checked", false);
});

it("keeps edits pinned until the admin explicitly loads a newer publication", async () => {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><IntakeGroupPreview actor="admin" /></QueryClientProvider>);
  fireEvent.click(screen.getByText(/groups selected/));
  await screen.findByText("Added · Production Batches");
  fireEvent.click(screen.getByLabelText("Vehicle & Power"));
  fireEvent.change(screen.getByLabelText("Reason for change"), { target: { value: "Bench" } });
  expect(screen.getByText("Save draft")).toHaveProperty("disabled", false);
  client.setQueryData(["intake-revisions", "admin"], [
    { revision: 4, base_revision: 2, group_ids: [1, 6], author_id: "other", rationale: "New", reviewed_at: "now", published_at: "now" },
  ]);
  await screen.findByText(/Revision 4 is now active/);
  expect(screen.getByLabelText("Vehicle & Power")).toHaveProperty("checked", false);
  expect(screen.getByText("Save draft")).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByText("Load current groups and discard draft"));
  expect(screen.getByLabelText("Vehicle & Power")).toHaveProperty("checked", true);
  expect(screen.getByLabelText("Production Batches")).toHaveProperty("checked", true);
  expect(screen.getByLabelText("Reason for change")).toHaveProperty("value", "");
});
