import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { savePhase9Record } from "@/lib/phase9.functions";
import { useAuth } from "@/hooks/useAuth";
import { PermissionGate } from "@/components/PermissionGate";
import { phase9WritePermissions, type Phase9Table } from "@/lib/phase9-permissions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
const sb = supabase as any;
type InputConfig = {
  key: string;
  label: string;
  type?: "text" | "date" | "number" | "textarea";
  options?: { value: string; label: string }[];
  required?: boolean;
};
export type Phase9Config = {
  eyebrow: string;
  title: string;
  description: string;
  table: Phase9Table;
  columns: { key: string; label: string }[];
  inputs: InputConfig[];
  createLabel?: string;
};
export function Phase9ListPage({ config }: { config: Phase9Config }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    data = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [config.table],
    queryFn: async () => {
      if (config.table === "customer_complaints") {
        const { data, error } = await supabase
          .from("customer_complaints")
          .select(
            "id,complaint_code,title,severity,status,response_due_date,closure_due_date,dispatch_id,dispatch:production_dispatches!customer_complaints_dispatch_id_fkey(dispatch_number)",
          )
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map((record): Record<string, unknown> => ({
          ...record,
          dispatch_number:
            record.dispatch?.dispatch_number ?? (record.dispatch_id ? "Unavailable" : null),
        }));
      }
      if (config.table === "customer_warranty_claims") {
        const { data, error } = await supabase
          .from("customer_warranty_claims")
          .select(
            "id,claim_code,claim_summary,complaint_id,eligibility_status,status,complaint:customer_complaints!customer_warranty_claims_complaint_id_fkey(complaint_code)",
          )
          .order("created_at", { ascending: false });
        if (error) throw error;
        return (data ?? []).map((claim): Record<string, unknown> => ({
          ...claim,
          complaint_code:
            claim.complaint?.complaint_code ?? (claim.complaint_id ? "Unavailable" : null),
        }));
      }
      const { data, error } = await sb
        .from(config.table)
        .select(["id", ...config.columns.map((column) => column.key)].join(","))
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Record<string, unknown>[];
    },
  });
  return (
    <section className="space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">{config.eyebrow}</p>
          <h1 className="mt-1 text-2xl font-semibold">{config.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{config.description}</p>
        </div>
        <PermissionGate permission={phase9WritePermissions[config.table]}>
          <Button onClick={() => setOpen(true)}>
            <Plus />
            {config.createLabel ?? "New record"}
          </Button>
        </PermissionGate>
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {config.columns.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isError ? (
              <TableRow>
                <TableCell className="py-10 text-center" colSpan={config.columns.length}>
                  Records could not be loaded.{" "}
                  <Button variant="link" onClick={() => void refetch()}>
                    Retry
                  </Button>
                </TableCell>
              </TableRow>
            ) : isLoading ? (
              <TableRow>
                <TableCell className="py-10 text-center" colSpan={config.columns.length}>
                  Loading…
                </TableCell>
              </TableRow>
            ) : data.length ? (
              data.map((record) => (
                <TableRow key={String(record.id)}>
                  {config.columns.map((column) => (
                    <TableCell key={column.key}>
                      {String(record[column.key] ?? "—").replaceAll("_", " ")}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  className="py-10 text-center text-muted-foreground"
                  colSpan={config.columns.length}
                >
                  No records yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
      <PermissionGate permission={phase9WritePermissions[config.table]}>
        <CreateDialog
          key={config.table}
          config={config}
          open={open}
          onOpenChange={setOpen}
          onSaved={() => queryClient.invalidateQueries({ queryKey: [config.table] })}
        />
      </PermissionGate>
    </section>
  );
}
function CreateDialog({
  config,
  open,
  onOpenChange,
  onSaved,
}: {
  config: Phase9Config;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [values, setValues] = useState<Record<string, string>>({});
  const isComplaint = config.table === "customer_complaints";
  const dispatches = useQuery({
    queryKey: ["complaint-dispatches", user?.id],
    enabled: Boolean(open && isComplaint && user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_dispatches")
        .select("id,dispatch_number")
        .eq("status", "DISPATCHED")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const complaints = useQuery({
    queryKey: ["warranty-complaints", user?.id],
    enabled: Boolean(open && config.table === "customer_warranty_claims" && user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("customer_complaints")
        .select("id,complaint_code,title")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const mutation = useMutation({
    mutationFn: () => {
      const payload = Object.fromEntries(
        config.inputs
          .filter((i) => values[i.key] !== undefined && values[i.key] !== "")
          .map((i) => [i.key, i.type === "number" ? Number(values[i.key]) : values[i.key]]),
      );
      return savePhase9Record({ data: { table: config.table, payload } });
    },
    onSuccess: () => {
      toast.success("Record saved");
      setValues({});
      onSaved();
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{config.createLabel ?? "New record"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          {config.inputs.map((input) => (
            <div className="grid gap-2" key={input.key}>
              <Label htmlFor={`phase9-${input.key}`}>
                {input.label}
                {input.required ? " *" : ""}
              </Label>
              {config.table === "customer_warranty_claims" && input.key === "complaint_id" ? (
                <>
                  <Select
                    value={values.complaint_id || "none"}
                    onValueChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        complaint_id: value === "none" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="phase9-complaint_id" disabled={!complaints.isSuccess}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No complaint</SelectItem>
                      {complaints.data?.map((complaint) => (
                        <SelectItem key={complaint.id} value={complaint.id}>
                          {complaint.complaint_code} · {complaint.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {complaints.isError && (
                    <p role="alert" className="text-sm text-muted-foreground">
                      Complaints could not be loaded.{" "}
                      <Button variant="link" onClick={() => void complaints.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    New claims start in Review required.
                  </p>
                </>
              ) : isComplaint && input.key === "dispatch_id" ? (
                <>
                  <Select
                    value={values.dispatch_id || "none"}
                    onValueChange={(value) =>
                      setValues((current) => ({
                        ...current,
                        dispatch_id: value === "none" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="phase9-dispatch_id" disabled={!dispatches.isSuccess}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No dispatch</SelectItem>
                      {dispatches.data?.map((dispatch) => (
                        <SelectItem key={dispatch.id} value={dispatch.id}>
                          {dispatch.dispatch_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {dispatches.isPending && (
                    <p className="text-sm text-muted-foreground">Loading completed dispatches…</p>
                  )}
                  {dispatches.isError && (
                    <p className="text-sm text-muted-foreground">
                      Dispatches could not be loaded.{" "}
                      <Button variant="link" onClick={() => void dispatches.refetch()}>
                        Retry
                      </Button>
                    </p>
                  )}
                </>
              ) : input.type === "textarea" ? (
                <Textarea
                  id={`phase9-${input.key}`}
                  value={values[input.key] ?? ""}
                  onChange={(e) => setValues({ ...values, [input.key]: e.target.value })}
                />
              ) : input.options ? (
                <Select
                  value={values[input.key] ?? ""}
                  onValueChange={(value) => setValues({ ...values, [input.key]: value })}
                >
                  <SelectTrigger id={`phase9-${input.key}`}>
                    <SelectValue placeholder={`Select ${input.label.toLowerCase()}`} />
                  </SelectTrigger>
                  <SelectContent>
                    {input.options.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id={`phase9-${input.key}`}
                  type={input.type ?? "text"}
                  value={values[input.key] ?? ""}
                  onChange={(e) => setValues({ ...values, [input.key]: e.target.value })}
                />
              )}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              config.inputs.some((i) => i.required && !values[i.key]?.trim()) ||
              (isComplaint &&
                Boolean(values.dispatch_id) &&
                (!dispatches.isSuccess ||
                  !dispatches.data.some((item) => item.id === values.dispatch_id)))
            }
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
