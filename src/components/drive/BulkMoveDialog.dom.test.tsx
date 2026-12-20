/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { DriveNode } from "@/lib/drive";
import { BulkMoveDialog } from "./BulkMoveDialog";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
const source = { id: "source", parent_id: "parent", department_id: "dept", project_id: "project",
  node_type: "FOLDER", folder_kind: "STANDARD", is_locked: false, is_trashed: false };
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: () => {
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: source, error: null }) };
      return query;
    },
  },
}));
vi.mock("@/lib/drive", () => ({
  fetchChildren: async () => [
    source,
    { ...source, id: "target", name: "Reports" },
    { ...source, id: "other", project_id: "different", name: "Other project" },
  ],
}));
afterEach(cleanup);

it("submits only selected files to an eligible sibling in the same project", async () => {
  const user = userEvent.setup();
  const onMoved = vi.fn();
  rpc.mockResolvedValue({ data: 1, error: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <BulkMoveDialog sourceId="source" actorId="actor"
        files={[{ ...source, id: "file", parent_id: "source", node_type: "FILE", name: "Report" } as DriveNode]}
        onClose={vi.fn()} onMoved={onMoved} />
    </QueryClientProvider>,
  );
  await screen.findByRole("option", { name: "Reports" });
  expect(screen.queryByRole("option", { name: "Other project" })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Destination folder"), "target");
  await user.click(screen.getByRole("checkbox", { name: "Report" }));
  await user.click(screen.getByRole("button", { name: "Move selected files" }));
  await waitFor(() => expect(onMoved).toHaveBeenCalledOnce());
  expect(rpc).toHaveBeenCalledExactlyOnceWith("move_drive_sibling_files", {
    p_files: ["file"], p_source: "source", p_destination: "target",
  });
});
