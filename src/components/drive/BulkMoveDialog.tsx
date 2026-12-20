import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchChildren, type DriveNode } from "@/lib/drive";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type MoveClient = {
  rpc(name: "move_drive_sibling_files", args: {
    p_files: string[];
    p_source: string;
    p_destination: string;
  }): PromiseLike<{ data: number | null; error: { message: string } | null }>;
};

export function BulkMoveDialog({ sourceId, actorId, files, onClose, onMoved }: {
  sourceId: string;
  actorId: string;
  files: DriveNode[];
  onClose: () => void;
  onMoved: () => void | Promise<void>;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [destination, setDestination] = useState("");
  const scope = useQuery({
    queryKey: ["vault-move-siblings", actorId, sourceId],
    queryFn: async () => {
      const { data: source, error } = await supabase.from("drive_nodes")
        .select("id,department_id,project_id,parent_id,node_type,folder_kind,is_locked")
        .eq("id", sourceId).eq("is_trashed", false).maybeSingle();
      if (error) throw error;
      if (!source?.parent_id || !source.department_id || source.node_type !== "FOLDER" ||
        source.folder_kind !== "STANDARD" || source.is_locked) return null;

      const candidates = await fetchChildren(source.parent_id);
      const destinations = candidates.filter((node) => node.id !== source.id &&
        node.node_type === "FOLDER" && node.folder_kind === "STANDARD" &&
        node.parent_id === source.parent_id && node.department_id === source.department_id &&
        node.project_id === source.project_id && !node.is_locked && !node.is_trashed);
      return { source, destinations };
    },
  });
  const eligible = files.filter((file) => scope.data && file.parent_id === sourceId &&
    file.department_id === scope.data.source.department_id &&
    file.project_id === scope.data.source.project_id);
  const canMove = scope.isSuccess && Boolean(scope.data?.destinations.some((node) => node.id === destination)) &&
    selection.length > 0 && selection.length <= 50 &&
    selection.every((id) => eligible.some((file) => file.id === id));

  async function refreshMovedFiles() {
    try {
      await onMoved();
    } catch {
      toast.error("Files moved, but the Vault list could not be refreshed.", {
        action: { label: "Retry refresh", onClick: () => void refreshMovedFiles() },
      });
    }
  }

  const move = useMutation({
    mutationFn: async () => {
      if (!canMove) throw new Error("Select files and a destination in the same folder group.");
      const client = supabase as unknown as MoveClient;
      const { data, error } = await client.rpc("move_drive_sibling_files", {
        p_files: selection,
        p_source: sourceId,
        p_destination: destination,
      });
      if (error || data !== selection.length) {
        throw new Error(error?.message ?? "The file move could not be confirmed.");
      }
      return data;
    },
    onSuccess: async (count) => {
      toast.success(`Moved ${count} file${count === 1 ? "" : "s"}`);
      onClose();
      await refreshMovedFiles();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !move.isPending) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Move files</DialogTitle>
          <DialogDescription>Move up to 50 files to a folder under the same parent.</DialogDescription>
        </DialogHeader>
        {scope.isPending && <p role="status">Loading destination folders…</p>}
        {scope.isError && (
          <p role="alert">Destination folders could not be loaded. <Button variant="link" onClick={() => void scope.refetch()}>Retry</Button></p>
        )}
        {scope.isSuccess && !scope.data?.destinations.length && <p>No eligible destination folders are available.</p>}
        {Boolean(scope.data?.destinations.length) && (
          <>
            <label className="block text-sm">
              Destination folder
              <select className="mt-1 block w-full rounded-md border bg-background p-2"
                value={destination} disabled={move.isPending} onChange={(event) => setDestination(event.target.value)}>
                <option value="">Choose a folder</option>
                {scope.data?.destinations.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}
              </select>
            </label>
            <fieldset className="max-h-56 space-y-2 overflow-auto">
              <legend className="text-sm font-medium">Files ({selection.length} selected)</legend>
              {eligible.map((file) => (
                <label key={file.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={selection.includes(file.id)}
                    disabled={move.isPending || (!selection.includes(file.id) && selection.length >= 50)}
                    onCheckedChange={(checked) => setSelection((prior) => checked === true
                      ? [...prior, file.id] : prior.filter((id) => id !== file.id))} />
                  {file.name}
                </label>
              ))}
            </fieldset>
          </>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={move.isPending} onClick={onClose}>Cancel</Button>
          <Button disabled={!canMove || move.isPending} onClick={() => move.mutate()}>Move selected files</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
