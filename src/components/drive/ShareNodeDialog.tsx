import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Link2, Ban } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createShareLink, fetchShareLinks, revokeShareLink, type DriveNode } from "@/lib/drive";

export function ShareNodeDialog({
  node,
  onOpenChange,
}: {
  node: DriveNode | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [permission, setPermission] = useState<"VIEW" | "DOWNLOAD">("VIEW");
  const [expiry, setExpiry] = useState("7");
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  const {
    data: links = [],
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["drive_share_links", node?.id],
    queryFn: () => fetchShareLinks(node!.id),
    enabled: !!node,
  });

  const urlFor = (token: string) => `${window.location.origin}/file/${token}`;

  async function handleCreate() {
    if (!node || creating) return;
    setCreating(true);
    try {
      const link = await createShareLink(
        node.id,
        permission,
        expiry === "never" ? null : Number(expiry),
      );
      void refetch();
      try {
        await navigator.clipboard.writeText(urlFor(link.share_token));
        toast.success("External link created and copied");
      } catch {
        toast.success("External link created. Copy it from the list.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the link");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog
      open={!!node}
      onOpenChange={(open) => {
        if (!creating && !revoking) onOpenChange(open);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate">Share — {node?.name}</DialogTitle>
          <DialogDescription>
            Copy a portal link for someone who already has access to this file.
          </DialogDescription>
        </DialogHeader>

        <Button variant="outline" onClick={async () => {
          if (!node) return;
          const url = new URL("/drive", window.location.origin);
          url.searchParams.set("node", node.id);
          try {
            await navigator.clipboard.writeText(url.toString());
            toast.success("Portal link copied");
          } catch {
            toast.error("Could not copy the portal link.");
          }
        }}>
          <Copy className="mr-1 h-4 w-4" /> Copy portal link
        </Button>

        <p className="text-sm text-muted-foreground">
          Anyone with an active external link can open the file.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Permission</Label>
            <Select
              value={permission}
              onValueChange={(v) => setPermission(v as "VIEW" | "DOWNLOAD")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VIEW">View only</SelectItem>
                <SelectItem value="DOWNLOAD">View & download</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Expires</Label>
            <Select value={expiry} onValueChange={setExpiry}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">In 7 days</SelectItem>
                <SelectItem value="30">In 30 days</SelectItem>
                <SelectItem value="90">In 90 days</SelectItem>
                <SelectItem value="never">Never</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button onClick={handleCreate} disabled={creating || Boolean(revoking)}>
          <Link2 className="h-4 w-4 mr-1" /> {creating ? "Creating…" : "Create external link"}
        </Button>

        <div className="space-y-1">
          {isPending ? (
            <p className="text-sm text-muted-foreground">Loading external links…</p>
          ) : isError ? (
            <p role="alert" className="text-sm text-muted-foreground">
              External links could not be loaded.{" "}
              <Button variant="link" onClick={() => void refetch()}>
                Retry
              </Button>
            </p>
          ) : links.length === 0 ? (
            <p className="text-sm text-muted-foreground">No links yet.</p>
          ) : (
            links.map((l) => {
              const expired = l.expires_at && new Date(l.expires_at) < new Date();
              const dead = !!l.revoked_at || expired;
              return (
                <div
                  key={l.id}
                  className="flex items-center gap-2 rounded border px-2 py-1.5 text-xs"
                >
                  <span
                    className={
                      dead
                        ? "flex-1 line-through text-muted-foreground"
                        : "flex-1 truncate font-mono"
                    }
                  >
                    /file/{l.share_token.slice(0, 10)}…
                  </span>
                  <span className="text-muted-foreground">
                    {l.permission_level === "VIEW" ? "view" : "download"}
                  </span>
                  {!dead && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label="Copy external link"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(urlFor(l.share_token));
                            toast.success("Copied");
                          } catch {
                            toast.error("Could not copy the external link.");
                          }
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        aria-label="Revoke external link"
                        disabled={creating || Boolean(revoking)}
                        onClick={async () => {
                          if (revoking) return;
                          setRevoking(l.id);
                          try {
                            await revokeShareLink(l.id);
                            toast.success("External link revoked");
                          } catch (error) {
                            toast.error(
                              error instanceof Error
                                ? error.message
                                : "Could not revoke the external link.",
                            );
                          } finally {
                            await refetch();
                            setRevoking(null);
                          }
                        }}
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                  {dead && (
                    <span className="text-muted-foreground">
                      {l.revoked_at ? "revoked" : "expired"}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
