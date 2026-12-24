/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { PolicyPreview } from "./PolicyPreview";
const from = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "actor" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/lib/drive", () => ({ DRIVE_BUCKET: "project-drive" }));
vi.mock("./FilePreviewDialog", () => ({
  FilePreviewDialog: ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => (
    <button onClick={() => onOpenChange(false)}>Preview</button>
  ),
}));
afterEach(() => {
  cleanup();
  from.mockReset();
});
function read(data: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
}
const file = {
  id: "file",
  storage_bucket: "project-drive",
  storage_path: "path",
  node_type: "FILE",
  current_version: 3,
  is_locked: true,
  is_trashed: false,
  sha256_checksum: "checksum",
};
function mount() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <PolicyPreview policyId="policy" nodeId="file" />
    </QueryClientProvider>,
  );
}
it("matches the policy and rechecks the file after closing", async () => {
  const policy = read({ document_version: 3 });
  from
    .mockReturnValueOnce(policy)
    .mockReturnValueOnce(read(file))
    .mockReturnValueOnce(policy)
    .mockReturnValueOnce(read({ ...file, current_version: 4 }));
  mount();
  await userEvent.click(await screen.findByText("Preview"));
  expect(policy.eq).toHaveBeenCalledWith("document_node_id", "file");
  expect(policy.eq).toHaveBeenCalledWith("id", "policy");
  await userEvent.click(screen.getByText("Reopen policy file"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Preview")).toBeNull();
});
it.each([null, {}, { document_version: null }])(
  "does not read storage without a pinned policy %#",
  async (row) => {
    from.mockReturnValueOnce(read(row));
    mount();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(from).toHaveBeenCalledTimes(1);
  },
);
