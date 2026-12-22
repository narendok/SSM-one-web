import { expect, it, vi } from "vitest";
import { verifySavedProposal, type ProposalCheck } from "./verify-saved-proposal";
import { snapshotParameters } from "./snapshot-parameters";

const read = vi.hoisted(() => vi.fn());
const filter = vi.hoisted(() => vi.fn().mockReturnThis());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      expect(table).toBe("master_specification_versions");
      return { select: () => ({ eq: filter, maybeSingle: read }) };
    },
  },
}));
const saved = {
  customerId: "customer",
  opportunityId: "opp",
  specificationId: "spec",
  specificationNumber: "S-1",
  versionId: "version",
  versionNumber: 1,
  draft: { guidedParameters: [{ id: "INT-0047", value: "24 V" }] },
} as ProposalCheck;

it("checks all receipt pins and compares the saved question and units", async () => {
  read.mockResolvedValueOnce({
    data: { specification_data: snapshotParameters(saved.draft) },
    error: null,
  });
  expect(await verifySavedProposal(saved)).toBe("confirmed");
  expect(filter.mock.calls).toEqual([
    ["id", "version"],
    ["specification_id", "spec"],
    ["version_number", 1],
    ["master_specifications.opportunity_id", "opp"],
    ["master_specifications.customer_id", "customer"],
    ["master_specifications.specification_number", "S-1"],
  ]);
  read.mockResolvedValueOnce({ data: { specification_data: saved.draft }, error: null });
  expect(await verifySavedProposal(saved)).toBe("mismatch");
  read.mockRejectedValueOnce(new Error("offline"));
  expect(await verifySavedProposal(saved)).toBe("unavailable");
  expect(await verifySavedProposal({ ...saved, versionNumber: 2 })).toBe("mismatch");
  expect(read).toHaveBeenCalledTimes(3);
});
