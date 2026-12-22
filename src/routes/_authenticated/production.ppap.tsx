import { PermissionGate, usePermission } from "@/components/PermissionGate";
import { useAuth } from "@/hooks/useAuth";
import { productionCustomerLabel, productionCustomerOptions } from "@/lib/production-customers";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileCheck2, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createPhase7PpapPackage, decidePhase7PpapPackage } from "@/lib/production.functions";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
export const Route = createFileRoute("/_authenticated/production/ppap")({
  component: () => (
    <PermissionGate permission="production.view">
      <PpapPage />
    </PermissionGate>
  ),
  head: () => ({
    meta: [
      { title: "PPAP packages — SSM One" },
      { name: "description", content: "Controlled Production Part Approval Process packages." },
      { property: "og:title", content: "PPAP packages — SSM One" },
      {
        property: "og:description",
        content: "Prepare, submit and approve production part packages.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
const sb = supabase;
function PpapPage() {
  const { user } = useAuth();
  const canEdit = usePermission("production.edit");
  const canApprove = usePermission("production.approve");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const {
    data: packages = [],
    isError,
    isPending,
    refetch,
  } = useQuery({
    queryKey: ["production_ppap_packages", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await sb
        .from("production_ppap_packages")
        .select(
          "*, work_order:work_orders(work_order_number,product_name), customer:customers(id,legal_name,display_name,customer_code)",
        )
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const decide = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: "IN_REVIEW" | "SUBMITTED" | "APPROVED" | "REJECTED";
    }) => decidePhase7PpapPackage({ data: { packageId: id, status } }),
    onSuccess: () => {
      toast.success("PPAP package updated");
      qc.invalidateQueries({ queryKey: ["production_ppap_packages"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">PPAP packages</h1>
          <p className="text-sm text-muted-foreground">
            Production part approval packages linked to controlled work orders.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setOpen(true)}>
            <Plus />
            New PPAP package
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ClipboardCheck />
            Open packages
          </div>
          <p className="mt-1 text-2xl font-semibold">
            {isError || isPending
              ? "—"
              : packages.filter((item) => !["APPROVED", "REJECTED"].includes(item.status)).length}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <FileCheck2 />
            Approved
          </div>
          <p className="mt-1 text-2xl font-semibold">
            {isError || isPending
              ? "—"
              : packages.filter((item) => item.status === "APPROVED").length}
          </p>
        </Card>
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Package</TableHead>
              <TableHead>Work order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell colSpan={5} role="alert">
                  Could not load PPAP packages.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isPending ? (
              <TableRow>
                <TableCell colSpan={5}>Loading PPAP packages…</TableCell>
              </TableRow>
            ) : packages.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  No PPAP packages yet.
                </TableCell>
              </TableRow>
            ) : (
              packages.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">
                    {item.package_number}
                    <div className="text-xs text-muted-foreground">Rev {item.revision}</div>
                  </TableCell>
                  <TableCell>
                    {item.work_order?.work_order_number ?? "—"}
                    <div className="text-xs text-muted-foreground">
                      {item.work_order?.product_name ?? ""}
                    </div>
                  </TableCell>
                  <TableCell>{productionCustomerLabel(item.customer, item.customer_id)}</TableCell>
                  <TableCell>
                    <Badge variant={item.status === "REJECTED" ? "destructive" : "secondary"}>
                      {item.status.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-x-1">
                    {canApprove && item.status === "DRAFT" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: item.id, status: "IN_REVIEW" })}
                      >
                        Review
                      </Button>
                    )}
                    {canApprove && ["DRAFT", "IN_REVIEW"].includes(item.status) && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: item.id, status: "SUBMITTED" })}
                      >
                        Submit
                      </Button>
                    )}
                    {canApprove && item.status === "SUBMITTED" && (
                      <Button
                        size="sm"
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: item.id, status: "APPROVED" })}
                      >
                        Approve
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
      {open && canEdit && (
        <CreatePpap
          key={user?.id}
          open={open}
          onClose={() => setOpen(false)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["production_ppap_packages"] });
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
function CreatePpap({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [workOrderId, setWorkOrderId] = useState("");
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState("");
  const [revision, setRevision] = useState("A");
  const [notes, setNotes] = useState("");
  const { data: workOrders = [] } = useQuery({
    queryKey: ["production_ppap_work_orders", user?.id],
    queryFn: async () => {
      const { data, error } = await sb
        .from("work_orders")
        .select("id,work_order_number,product_name")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: Boolean(user && open),
  });
  const {
    data: customers = [],
    isError: customerError,
    isSuccess: ready,
    refetch: reload,
  } = useQuery(productionCustomerOptions(user?.id, open));
  const mutation = useMutation({
    mutationFn: () =>
      createPhase7PpapPackage({
        data: {
          workOrderId,
          customerId: customerId || null,
          revision,
          evidenceNotes: notes || null,
        },
      }),
    onSuccess: () => {
      toast.success("PPAP package created");
      onSaved();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New PPAP package</DialogTitle>
          <DialogDescription>
            Link the production approval package to a controlled work order.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>Work order</Label>
            <Select value={workOrderId} onValueChange={setWorkOrderId}>
              <SelectTrigger>
                <SelectValue placeholder="Select work order" />
              </SelectTrigger>
              <SelectContent>
                {workOrders.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.work_order_number} · {item.product_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Customer</Label>
            {customerError && (
              <p role="alert">
                Customers unavailable.{" "}
                <Button variant="link" onClick={() => void reload()}>
                  Retry
                </Button>
              </p>
            )}
            <Select disabled={!ready} value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger>
                <SelectValue placeholder="Optional customer" />
              </SelectTrigger>
              <SelectContent>
                {customers.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {productionCustomerLabel(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Revision</Label>
            <Input value={revision} onChange={(event) => setRevision(event.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label>Evidence notes</Label>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={
              !workOrderId ||
              mutation.isPending ||
              Boolean(customerId && (!ready || !customers.some((row) => row.id === customerId)))
            }
            onClick={() => mutation.mutate()}
          >
            Create package
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
