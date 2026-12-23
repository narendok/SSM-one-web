import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { linkQuoteOriginal } from "@/lib/quote-original.functions";
import type { Offer } from "./QuoteComparison";
import { toast } from "sonner";
export function QuoteOriginal({ quote }: { quote: Offer }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const qc = useQueryClient();
  const lookup = useMutation({
    mutationFn: async () => {
      const target = new URL(url.trim(), window.location.origin);
      if (target.origin !== window.location.origin || target.pathname !== "/drive")
        throw new Error("Use Copy portal link in this portal’s Vault.");
      const id = z.string().uuid().safeParse(target.searchParams.get("node"));
      if (!id.success) throw new Error("Choose the file link from Vault.");
      const { data, error } = await supabase
        .from("drive_nodes")
        .select("id,name,current_version,sha256_checksum,file_size_bytes")
        .eq("id", id.data)
        .eq("node_type", "FILE")
        .eq("is_trashed", false)
        .eq("storage_bucket", "project-drive")
        .single();
      if (error || !data?.sha256_checksum || !data.file_size_bytes)
        throw new Error("Original file unavailable or missing its checksum.");
      return { ...data, sha256_checksum: data.sha256_checksum };
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      const f = lookup.data;
      if (!f || !quote.rfq_id) throw new Error("Verify the original first.");
      return linkQuoteOriginal({
        data: {
          quote: quote.id,
          rfq: quote.rfq_id,
          vendor: quote.vendor_id,
          node: f.id,
          revision: f.current_version,
          checksum: f.sha256_checksum,
        },
      });
    },
    onSuccess: () => {
      toast.success("Original linked to quotation");
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["quotations"] });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!save.isPending && !lookup.isPending) setOpen(v);
      }}
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setUrl("");
          lookup.reset();
          save.reset();
          setOpen(true);
        }}
      >
        Link original
      </Button>
      <DialogContent>
        <DialogTitle>Supplier original · {quote.quotation_number}</DialogTitle>
        <DialogDescription>
          {quote.vendor?.name} · {quote.rfq?.rfq_number}. Upload the supplier file to the
          appropriate project folder in{" "}
          <a className="underline" href="/drive" target="_blank" rel="noreferrer">
            Vault
          </a>
          , then choose Copy portal link. This pins one revision and cannot replace an existing
          original.
        </DialogDescription>
        <Input
          aria-label="Vault file link"
          placeholder="Paste Vault file link"
          value={url}
          disabled={lookup.isPending || save.isPending}
          onChange={(e) => {
            lookup.reset();
            save.reset();
            setUrl(e.target.value);
          }}
        />
        {lookup.data ? (
          <>
            <p className="break-words">
              {lookup.data.name} · Revision {lookup.data.current_version} ·{" "}
              {lookup.data.file_size_bytes} bytes
            </p>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              Confirm original
            </Button>
          </>
        ) : (
          <Button disabled={!url.trim() || lookup.isPending} onClick={() => lookup.mutate()}>
            Check file
          </Button>
        )}
        {(lookup.error || save.error) && (
          <p role="alert">{(lookup.error ?? save.error)?.message}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { downloadOriginal } from "@/lib/quote-original-download";
export function DownloadQuoteOriginal({ quote, actorId }: { quote: Offer; actorId: string }) {
  const download = useMutation({
    mutationFn: () => downloadOriginal(quote.id, quote.source_file_path ?? "", actorId),
    onSuccess: ({ file, filename, revision }) => {
      const url = URL.createObjectURL(file);
      try {
        const anchor = document.createElement("a");
        anchor.download = filename;
        anchor.href = url;
        anchor.click();
        toast.success("Revision " + revision + " verified. Download requested.");
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={download.isPending}
      onClick={() => download.mutate()}
    >
      {download.isPending ? "Verifying…" : "Download original"}
    </Button>
  );
}
