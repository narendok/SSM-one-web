import { it, expect } from "vitest";
import { policyNode, validPolicyFile } from "./hr-policy-file";
const id = "00000000-0000-4000-8000-000000005555";
const origin = "https://portal.example";
it("accepts only a single same-origin Vault link or text-only policy", () => {
  expect(policyNode("", origin)).toBeNull();
  expect(policyNode(origin + "/drive?node=" + id, origin)).toBe(id);
  for (const link of [
    "https://another.example/drive?node=" + id,
    "/drive?node=bad",
    "/drive?node=" + id + "&node=" + id,
    "/other?node=" + id,
  ])
    expect(() => policyNode(link, origin)).toThrow();
});
it("requires the locked, visible file at the pinned revision", () => {
  const file = {
    node_type: "FILE",
    current_version: 2,
    is_locked: true,
    is_trashed: false,
    sha256_checksum: "checksum",
  };
  expect(validPolicyFile(file, 2)).toBe(true);
  for (const change of [
    { node_type: "FOLDER" },
    { current_version: 3 },
    { is_locked: false },
    { is_trashed: true },
    { sha256_checksum: null },
  ])
    expect(validPolicyFile({ ...file, ...change }, 2)).toBe(false);
  expect(validPolicyFile(null, 2)).toBe(false);
  expect(validPolicyFile(file, null)).toBe(false);
});
