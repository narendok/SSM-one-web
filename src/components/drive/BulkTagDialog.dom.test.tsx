/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { DriveNode } from "@/lib/drive";
import { BulkTagDialog } from "./BulkTagDialog";

const { rpc, showError } = vi.hoisted(() => ({ rpc: vi.fn(), showError: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: showError } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        order: async () => ({ data: [{ id: "tag-1", label: "Released" }], error: null }),
      };
      return query;
    },
  },
}));

afterEach(cleanup);

it("retries only the tag-list read after the write succeeds", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const onApplied = vi.fn()
    .mockRejectedValueOnce(new Error("Read unavailable"))
    .mockResolvedValueOnce(undefined);
  rpc.mockResolvedValue({ data: 1, error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const file = { id: "file-1", name: "Report", department_id: "quality", project_id: "project" } as DriveNode;
  render(
    <QueryClientProvider client={client}>
      <BulkTagDialog actorId="operator" files={[file]} onClose={onClose} onApplied={onApplied} />
    </QueryClientProvider>,
  );

  await screen.findByRole("option", { name: "Released" });
  await user.selectOptions(screen.getByLabelText("Tag"), "tag-1");
  await user.click(screen.getByRole("checkbox", { name: "Report" }));
  await user.click(screen.getByRole("button", { name: "Apply tag" }));
  await waitFor(() => expect(showError).toHaveBeenCalledOnce());

  const [message, options] = showError.mock.calls[0];
  expect(message).toContain("Tag saved");
  expect(options.action.label).toBe("Retry refresh");
  options.action.onClick();
  await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(2));
  expect(onClose).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("add_drive_document_tag", {
    p_nodes: ["file-1"], p_tag: "tag-1",
  });
});