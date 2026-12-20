import { beforeEach, expect, it, vi } from "vitest";
import { uploadRevision, type DriveNode } from "./drive";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  insert: vi.fn(),
  readArchive: vi.fn(),
  update: vi.fn(),
  filters: [] as Array<[string, unknown]>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) },
    storage: { from: () => ({ upload: mocks.upload }) },
    from: (table: string) => {
      const updateQuery = {
        eq: (key: string, value: unknown) => {
          mocks.filters.push([key, value]);
          return updateQuery;
        },
        select: () => updateQuery,
        maybeSingle: mocks.update,
      };
      const archiveQuery = { eq: () => archiveQuery, maybeSingle: mocks.readArchive };
      return table === "drive_nodes"
        ? { update: () => updateQuery }
        : { insert: mocks.insert, select: () => archiveQuery };
    },
  },
}));

const node = {
  id: "file-1",
  node_type: "FILE",
  current_version: 3,
  storage_path: "existing.pdf",
  sha256_checksum: "recorded-checksum",
} as DriveNode;
const file = new File(["revision"], "revision.pdf", { type: "application/pdf" });

beforeEach(() => {
  mocks.upload.mockReset().mockResolvedValue({ error: null });
  mocks.insert.mockReset().mockResolvedValue({ error: null });
  mocks.update.mockReset().mockResolvedValue({ data: { id: node.id }, error: null });
  mocks.readArchive.mockReset();
  mocks.filters.length = 0;
});

it("leaves the current node untouched when history cannot be written", async () => {
  const error = new Error("History unavailable");
  mocks.insert.mockResolvedValue({ error });
  await expect(uploadRevision(node, file, "")).rejects.toThrow("History unavailable");
  expect(mocks.filters).toEqual([]);
});

it("requires the expected version and reports a concurrent update as unconfirmed", async () => {
  mocks.update.mockResolvedValue({ data: null, error: null });
  await expect(uploadRevision(node, file, "")).rejects.toThrow("The file changed");
  expect(mocks.filters).toContainEqual(["current_version", 3]);
  expect(mocks.filters).toContainEqual(["is_locked", false]);
  expect(mocks.filters).toContainEqual(["is_trashed", false]);
});

it("allows a retry only when the existing archive identifies the same previous file", async () => {
  mocks.insert.mockResolvedValue({ error: { code: "23505" } });
  mocks.readArchive.mockResolvedValue({
    data: { storage_path: node.storage_path, sha256_checksum: node.sha256_checksum },
    error: null,
  });
  await expect(uploadRevision(node, file, "")).resolves.toBeUndefined();

  mocks.filters.length = 0;
  mocks.readArchive.mockResolvedValue({
    data: { storage_path: "other.pdf", sha256_checksum: node.sha256_checksum },
    error: null,
  });
  await expect(uploadRevision(node, file, "")).rejects.toThrow(
    "The previous version could not be confirmed",
  );
  expect(mocks.filters).toEqual([]);
});
