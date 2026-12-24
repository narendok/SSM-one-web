import { z } from "zod";

export function policyNode(link: string, origin: string) {
  if (!link.trim()) return null;
  const url = new URL(link.trim(), origin);
  const id = z.string().uuid().safeParse(url.searchParams.get("node"));
  if (
    url.origin !== origin ||
    url.pathname !== "/drive" ||
    !id.success ||
    url.searchParams.getAll("node").length !== 1
  )
    throw new Error("Use Copy portal link on a file in this portal’s Vault.");
  return id.data;
}

export function validPolicyFile(
  file: {
    node_type: string;
    is_locked: boolean;
    is_trashed: boolean;
    current_version: number;
    sha256_checksum: string | null;
  } | null,
  version?: number | null,
) {
  return (
    !!file &&
    file.node_type === "FILE" &&
    file.is_locked &&
    !file.is_trashed &&
    !!file.sha256_checksum &&
    file.current_version > 0 &&
    (version === undefined || file.current_version === version)
  );
}
