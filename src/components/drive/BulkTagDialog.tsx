import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { DriveNode } from "@/lib/drive";

type Tag = { id: string; label: string };
type TagClient = {
  from(name: "drive_document_tags"): {
    select(columns: string): { eq(column: string, value: boolean): {
      order(column: string): PromiseLike<{ data: Tag[] | null; error: { message: string } | null }>;
    } };
  };
  rpc(name: "add_drive_document_tag", args: { p_nodes: string[]; p_tag: string }):
    PromiseLike<{ data: number | null; error: { message: string } | null }>;
};
const client = supabase as unknown as TagClient;
const maxFiles = 50;

export function BulkTagDialog({ files, actorId, onClose, onApplied }: {
  files: DriveNode[]; actorId: string; onClose: () => void; onApplied: () => Promise<void>;
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [tag, setTag] = useState("");
  const tags = useQuery({
    queryKey: ["drive-active-document-tags", actorId],
    queryFn: async () => {
      const { data, error } = await client.from("drive_document_tags")
        .select("id,label").eq("is_active", true).order("label");
      if (error) throw error;
      return data ?? [];
    },
  });
  const selected = files.filter((file) => selection.includes(file.id));
  const first = selected[0];
  const sameScope = Boolean(first?.department_id && selected.every((file) =>
    file.department_id === first.department_id && file.project_id === first.project_id,
  ));
  const canApply = tags.isSuccess && tags.data.some((entry) => entry.id === tag) && sameScope &&
    selected.length === selection.length && selected.length <= maxFiles;
  async function refreshTags() {
    try {
      await onApplied();
    } catch {
      toast.error("Tag saved, but the Vault list could not be refreshed.", {
        action: { label: "Retry refresh", onClick: () => void refreshTags() },
      });
    }
  }
  const apply = useMutation({
    mutationFn: async () => {
      if (!canApply) throw new Error("Select an active tag and files from one scope.");
      const { data, error } = await client.rpc("add_drive_document_tag", {
        p_nodes: selected.map((file) => file.id),
        p_tag: tag,
      });
      if (error || typeof data !== "number") throw new Error(error?.message ?? "Tagging could not be confirmed.");
      return data;
    },
    onSuccess: async (count) => {
      toast.success(count ? `Tag added to ${count} file${count === 1 ? "" : "s"}` : "The selected files already have this tag");
      onClose();
      await refreshTags();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !apply.isPending) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Tag files</DialogTitle>
          <DialogDescription>Apply one active tag to up to 50 files in the same department and project. File access stays the same.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="vault-bulk-tag">Tag</Label>
          <select id="vault-bulk-tag" className="block w-full rounded-md border bg-background p-2 text-sm"
            disabled={!tags.isSuccess || apply.isPending} value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">Choose a tag</option>
            {tags.data?.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
          {tags.isPending && <p>Loading tags…</p>}
          {tags.isSuccess && !tags.data.length && <p>No active tags are available.</p>}
          {tags.isError && <p role="alert">Tags could not be loaded. <Button variant="link" onClick={() => void tags.refetch()}>Retry</Button></p>}
        </div>
        <fieldset className="max-h-56 space-y-2 overflow-auto">
          <legend className="text-sm font-medium">Files ({selected.length} selected)</legend>
          {files.map((file) => (
            <label key={file.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={selection.includes(file.id)}
                disabled={apply.isPending || (!selection.includes(file.id) && selection.length >= maxFiles)}
                onCheckedChange={(checked) => setSelection((current) => checked
                  ? [...current, file.id] : current.filter((id) => id !== file.id))} />
              {file.name}
            </label>
          ))}
        </fieldset>
        {selected.length > 0 && !sameScope && <p role="alert">Choose files within one department and project.</p>}
        <DialogFooter>
          <Button variant="outline" disabled={apply.isPending} onClick={onClose}>Cancel</Button>
          <Button disabled={!canApply || apply.isPending} onClick={() => apply.mutate()}>Apply tag</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
