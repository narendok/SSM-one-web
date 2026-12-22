import { latestEol } from "@/lib/production-eol";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, PackageCheck, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { decidePhase7FinishedGoodsRelease } from "@/lib/production.functions";
import { PermissionGate } from "@/components/PermissionGate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/production/release")({
  component: FinishedGoodsReleasePage,
  head: () => ({
    meta: [
      { title: "Finished goods release — SSM One" },
      {
        name: "description",
        content: "Approval-controlled release of tested serialized finished goods.",
      },
      { property: "og:title", content: "Finished goods release — SSM One" },
      {
        property: "og:description",
        content: "Release approved production units for packaging and dispatch.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
const sb = supabase as any;
function FinishedGoodsReleasePage() {
  const qc = useQueryClient();
  const [unit, setUnit] = useState<any | null>(null);
  const {
    data: units = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["production_finished_goods_candidates"],
    queryFn: async () => {
      const { data, error } = await sb
        .from("production_units")
        .select(
          "*, work_order:work_orders(work_order_number,product_name), release:production_finished_goods_releases(status,packaging_reference,release_notes,released_at)",
        )
        .in("unit_status", ["PASSED", "PACKED", "HOLD"])
        .order("completed_at", { ascending: false });
      if (error) throw error;
      return data as any[];
    },
  });
  const released = units.filter((item) => item.release?.status === "RELEASED").length;
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold">Finished goods release</h1>
        <p className="text-sm text-muted-foreground">
          Approve tested serialized units for packaging and controlled dispatch.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          icon={<CheckCircle2 />}
          label="Test passed"
          value={
            isLoading || isError
              ? null
              : units.filter((item) => item.unit_status === "PASSED").length
          }
        />
        <Metric
          icon={<PackageCheck />}
          label="Released"
          value={isLoading || isError ? null : released}
        />
        <Metric
          icon={<ShieldAlert />}
          label="Blocked"
          value={units.filter((item) => item.release?.status === "BLOCKED").length}
        />
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Serial</TableHead>
              <TableHead>Work order</TableHead>
              <TableHead>Unit status</TableHead>
              <TableHead>Release status</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  Release candidates could not be loaded.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : units.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  No tested units are awaiting release.
                </TableCell>
              </TableRow>
            ) : (
              units.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.serial_number}</TableCell>
                  <TableCell>
                    {item.work_order?.work_order_number ?? "—"}
                    <div className="text-xs text-muted-foreground">
                      {item.work_order?.product_name ?? ""}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={item.unit_status === "HOLD" ? "destructive" : "secondary"}>
                      {item.unit_status.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={item.release?.status === "BLOCKED" ? "destructive" : "secondary"}
                    >
                      {item.release?.status ?? "PENDING"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <PermissionGate permission="production.approve">
                      <Button
                        size="sm"
                        disabled={
                          item.unit_status !== "PASSED" && item.unit_status !== "HOLD" && item.release?.status !== "RELEASED"
                        }
                        onClick={() => setUnit(item)}
                      >
                        {item.release?.status === "RELEASED" ? "Update" : "Review release"}
                      </Button>
                    </PermissionGate>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
      {unit && (
        <ReleaseDialog
          key={unit.id}
          unit={unit}
          onClose={() => setUnit(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ["production_finished_goods_candidates"] });
            void qc.invalidateQueries({ queryKey: ["production_dispatch_candidates"] });
            setUnit(null);
          }}
        />
      )}
    </div>
  );
}
function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | null;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-2xl font-semibold">{value ?? "—"}</p>
    </Card>
  );
}
function ReleaseDialog({
  unit,
  onClose,
  onSaved,
}: {
  unit: {
    id: string;
    serial_number: string;
    unit_status: string;
    release?: {
      status: string;
      packaging_reference: string | null;
      release_notes: string | null;
    } | null;
  };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reference, setReference] = useState(unit.release?.packaging_reference ?? "");
  const [notes, setNotes] = useState(unit.release?.status === "BLOCKED" ? "" : unit.release?.release_notes ?? "");
  const [reason, setReason] = useState("");
  const evidence = useQuery({
    queryKey: ["finished-goods-eol", unit.id],
    queryFn: () => latestEol(unit.id),
    retry: false,
  });
  const test = evidence.data;
  const [routeReviewed, setRouteReviewed] = useState(false);
  const route = useQuery({
    queryKey: ["finished-goods-eol-route", unit.id],
    enabled: evidence.isSuccess && !test,
    retry: false,
    queryFn: async () => {
      const { data, error } = await sb.rpc("unit_has_eol_station", { p_unit: unit.id });
      if (error?.code === "PGRST202") return null;
      if (error) throw error;
      return data as boolean | null;
    },
  });
  const passed = test && test.result === "PASS" && test.tested_by && test.approved_by &&
    test.tested_by !== test.approved_by && test.approved_at &&
    Date.parse(test.tested_at) <= Date.parse(test.approved_at) && Date.parse(test.approved_at) <= Date.now();
  const releaseAllowed = unit.unit_status !== "HOLD" && evidence.isSuccess && !evidence.isFetching &&
    (test ? passed : route.isSuccess && !route.isFetching && route.data !== true && routeReviewed && notes.trim().length > 0) && !reason.trim();
  const [receipt, setReceipt] = useState<{ id: string; status: "RELEASED" | "BLOCKED" } | null>(null);
  const mutation = useMutation({
    retry: false,
    mutationFn: async (status: "RELEASED" | "BLOCKED") => {
      const packagingReference = reference.trim() || null;
      const decisionNote = (status === "BLOCKED" ? reason : notes).trim() || null;
      if (!receipt && status === "RELEASED" && !releaseAllowed) throw new Error("Review current EOL evidence first.");
      const id = receipt?.id ?? await decidePhase7FinishedGoodsRelease({
        data: { unitId: unit.id, status, packagingReference, notes: decisionNote },
      });
      setReceipt({ id, status });
      const { data, error } = await sb.from("production_finished_goods_releases")
        .select("id,production_unit_id,status,packaging_reference,release_notes")
        .eq("id", id).eq("production_unit_id", unit.id).maybeSingle();
      if (error || !data || data.id !== id || data.production_unit_id !== unit.id || data.status !== status ||
        (data.packaging_reference?.trim() || null) !== packagingReference ||
        (data.release_notes?.trim() || null) !== decisionNote) {
        throw new Error("Saved decision could not be verified. Check again before submitting another decision.");
      }
    },
    onSuccess: (_, status) => {
      toast.success(status === "BLOCKED" ? "Release blocked" : "Finished goods released");
      onSaved();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog
      open={Boolean(unit)}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {unit.release?.status === "RELEASED"
              ? "Update release details"
              : "Release finished goods"}
          </DialogTitle>
          <DialogDescription>{unit?.serial_number ?? ""}</DialogDescription>
        </DialogHeader>
        {evidence.isPending ? <p>Checking EOL evidence…</p> : evidence.isError ?
          <p role="alert">EOL history unavailable. <Button variant="link" onClick={() => evidence.refetch()}>Retry</Button></p> :
          test ? <div className="text-sm">
            <p>Latest EOL · {test.result} · {new Date(test.tested_at).toLocaleString()}</p>
            <p>{passed ? "Independently approved" : "An independently approved EOL pass is required."}</p>
            {test.notes && <p className="break-words">{test.notes}</p>}
          </div> : route.isError ? <p role="alert">Route check unavailable. <Button variant="link" onClick={() => route.refetch()}>Retry route check</Button></p>
          : route.isPending ? <p>Checking work order…</p>
          : route.data === true ? <p role="alert">Required EOL test missing. Record and approve the test before release.</p>
          : <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" disabled={mutation.isPending || !!receipt} checked={routeReviewed}
                onChange={event => setRouteReviewed(event.target.checked)} />
              No EOL record visible. I verified that the approved route does not require EOL and documented the reason in the release note.
            </label>}
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        <fieldset disabled={mutation.isPending || !!receipt} className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label>Packaging reference</Label>
            <Input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Carton, label, or packing reference"
            />
          </div>
          <div className="grid gap-2">
            <Label>Release note</Label>
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Approval evidence or release conditions"
            />
          </div>
        </fieldset>
        {unit.unit_status === "HOLD" && <p role="alert">Clear the quality hold before releasing this unit.</p>}
        <Label htmlFor="block-reason">Reason for blocking release</Label>
        <Input id="block-reason" value={reason} onChange={event => setReason(event.target.value)}
          placeholder="Required only to block dispatch" disabled={mutation.isPending || !!receipt} />
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
            {receipt ? "Close" : "Cancel"}
          </Button>
          {receipt ? <Button disabled={mutation.isPending} onClick={() => mutation.mutate(receipt.status)}>Verify again</Button> : <>
          <Button variant="destructive" disabled={mutation.isPending || !reason.trim()}
            onClick={() => mutation.mutate("BLOCKED")}>Block release</Button>
          <Button disabled={mutation.isPending || !releaseAllowed}
            onClick={() => mutation.mutate("RELEASED")}>
            {unit.release?.status === "RELEASED" ? "Save release details" : "Release unit"}
          </Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
