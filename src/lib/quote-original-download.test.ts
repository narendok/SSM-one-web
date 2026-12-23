import { vi, it, expect } from "vitest";
import { downloadOriginal } from "./quote-original-download";
const m = vi.hoisted(() => ({ user: vi.fn(), lookup: vi.fn(), download: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: m.user },
    from: () => ({ select: () => ({ eq: m.eq }) }),
    storage: { from: () => ({ download: m.download }) },
  },
}));
it.each([
  "verified",
  "tampered",
  "switched",
  "no access",
  "wrong path",
  "missing",
  "not activated",
])("checks pinned quote bytes (%s)", async (scenario) => {
  vi.resetAllMocks();
  m.user
    .mockResolvedValueOnce({ data: { user: { id: "a" } } })
    .mockResolvedValue({ data: { user: { id: scenario === "switched" ? "b" : "a" } } });
  m.eq.mockReturnValue({ maybeSingle: m.lookup });
  m.lookup.mockResolvedValue({
    error: scenario === "not activated" ? { code: "PGRST205" } : null,
    data:
      scenario === "no access"
        ? null
        : {
            revision: 1,
            storage_path: scenario === "wrong path" ? "new.pdf" : "old.pdf",
            checksum: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
          },
  });
  m.download.mockResolvedValue({
    data: scenario === "missing" ? null : new Blob([scenario === "tampered" ? "xyz" : "abc"]),
  });
  const result = downloadOriginal("q", "old.pdf", "a");
  if (scenario === "verified")
    await expect(result).resolves.toMatchObject({
      revision: 1,
      filename: "supplier-quote-q-v1.pdf",
    });
  else await expect(result).rejects.toThrow(/changed|unavailable|activation/);
  expect(m.eq).toHaveBeenCalledWith("quotation_id", "q");
  if (["wrong path", "no access", "not activated"].includes(scenario))
    expect(m.download).not.toHaveBeenCalled();
  else expect(m.download).toHaveBeenCalledWith("old.pdf");
});
