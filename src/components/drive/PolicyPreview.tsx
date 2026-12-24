import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { DRIVE_BUCKET, type DriveNode } from "@/lib/drive";
import { validPolicyFile } from "@/lib/hr-policy-file";
import { FilePreviewDialog } from "./FilePreviewDialog";
import { Button } from "@/components/ui/button";

export function PolicyPreview({ policyId, nodeId }: { policyId: string; nodeId?: string }) {
  const { user } = useAuth();
  const [closed, setClosed] = useState(false);
  const file = useQuery({
    queryKey: ["policy-preview", user?.id, policyId, nodeId],
    enabled: !!user && !!nodeId && !!policyId && !closed,
    retry: false,
    refetchOnMount: "always",
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const policy = await supabase
        .from("hr_policies")
        .select("*")
        .eq("id", policyId)
        .eq("document_node_id", nodeId!)
        .abortSignal(signal)
        .maybeSingle();
      const row = policy.data;
      if (
        policy.error ||
        !row ||
        !("document_version" in row) ||
        typeof row.document_version !== "number"
      )
        return null;
      const result = await supabase
        .from("drive_nodes")
        .select("*")
        .eq("id", nodeId!)
        .abortSignal(signal)
        .maybeSingle();
      const node = result.data;
      if (
        result.error ||
        !node?.storage_path ||
        node.storage_bucket !== DRIVE_BUCKET ||
        !validPolicyFile(node, row.document_version)
      )
        return null;
      return node as DriveNode;
    },
  });
  if (!user || !nodeId || !policyId)
    return <p role="alert">Sign in and reopen the link from HR policies.</p>;
  if (closed) return <Button onClick={() => setClosed(false)}>Reopen policy file</Button>;
  if (file.isFetching || file.isPending) return <p role="status">Checking Vault revision…</p>;
  if (file.isError || !file.data)
    return (
      <p role="alert">
        The policy file is unavailable or changed. Contact HR.{" "}
        <Button variant="link" onClick={() => void file.refetch()}>
          Retry
        </Button>
      </p>
    );
  return (
    <FilePreviewDialog
      key={user.id + file.data.id}
      node={file.data}
      onOpenChange={(open) => setClosed(!open)}
    />
  );
}
