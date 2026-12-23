import { QuoteDecision } from "@/components/procurement/QuoteDecision";
import { QuoteOrder } from "@/components/procurement/QuoteOrder";
import { QuoteOriginal, DownloadQuoteOriginal } from "@/components/procurement/QuoteOriginal";
import { canQuote, quotationInput } from "@/lib/quotation-input";
import { PermissionGate } from "@/components/PermissionGate";
import { useAuth } from "@/hooks/useAuth";
import { readInventoryPages } from "@/lib/assignment-pages";
import { z } from "zod";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { createQuotation, createRfq } from "@/lib/phase6.functions";
import {
  QuoteComparison,
  subtotal,
  type Offer as Quotation,
} from "@/components/procurement/QuoteComparison";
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

export const Route = createFileRoute("/_authenticated/procurement/rfqs")({
  component: RfqsPage,
  validateSearch: (s: Record<string, unknown>): { request?: string } => ({
    request: z.string().uuid().optional().parse(s.request),
  }),
  head: () => ({
    meta: [
      { title: "RFQs and quotations — SSM One" },
      {
        name: "description",
        content:
          "Invite suppliers, record quotations, and confirm commercial decisions with traceable purchasing controls.",
      },
      { property: "og:title", content: "RFQs and quotations — SSM One" },
      {
        property: "og:description",
        content: "Manage supplier RFQs and quotation review decisions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const sb = supabase as any;
type Rfq = {
  id: string;
  rfq_number: string;
  status: string;
  response_due_date: string | null;
  terms: string | null;
  created_at: string;
  purchase_request?: { request_number: string } | null;
  vendors?: {
    id: string;
    vendor_id: string;
    status: string;
    vendor?: { name: string; is_active: boolean; supplier_status: string } | null;
  }[];
};

type QuoteLine = {
  mpn: string;
  description: string;
  quantity: number;
  unit_price: number | "";
  moq: string;
  lead_time_days: string;
  notes: string;
};

function RfqsPage() {
  const { user } = useAuth();
  const { request } = Route.useSearch();
  return user ? (
    <PermissionGate permission="procurement.view">
      <Register key={user.id + (request ?? "")} actorId={user.id} request={request} />
    </PermissionGate>
  ) : null;
}
function Register({ actorId, request }: { actorId: string; request?: string }) {
  const navigate = Route.useNavigate();
  const [rfqOpen, setRfqOpen] = useState(Boolean(request));
  const [compareId, setCompareId] = useState("");
  const [quoteFor, setQuoteFor] = useState<Rfq | null>(null);
  const qc = useQueryClient();
  const {
    data: rfqs = [],
    isLoading: rfqsLoading,
    isError: rfqsError,
    refetch: reloadrfqs,
  } = useQuery({
    queryKey: ["rfqs", actorId],
    queryFn: () =>
      readInventoryPages<Rfq>(async (from, to) => {
        const { data, error, count } = await sb
          .from("rfqs")
          .select(
            "*, purchase_request:purchase_requests(request_number), vendors:rfq_vendors(id,vendor_id,status,vendor:vendors(name,is_active,supplier_status))",
            { count: "exact" },
          )
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to);
        if (error) throw error;
        return { data, count };
      }),
  });
  const {
    data: quotations = [],
    isLoading: quotationsLoading,
    isError: quotationsError,
    refetch: reloadquotations,
  } = useQuery({
    queryKey: ["quotations", actorId],
    queryFn: () =>
      readInventoryPages<Quotation>(async (from, to) => {
        const { data, error, count } = await sb
          .from("quotations")
          .select(
            "id,rfq_id,quotation_number,vendor_id,currency,status,lead_time_days,payment_terms,valid_until,quoted_at,source_file_path,vendor:vendors(name),rfq:rfqs(rfq_number),items:quotation_items(quantity,unit_price,mpn,description,lead_time_days,moq),item_count:quotation_items(count)",
            { count: "exact" },
          )
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to);
        if (error) throw error;
        if (
          data?.some(
            (q: Quotation & { item_count: { count: number }[] }) =>
              q.items?.length !== q.item_count?.[0]?.count,
          )
        )
          throw new Error("Incomplete quote lines");
        return { data, count };
      }),
  });
  const totals = useMemo(
    () => ({
      awaiting: quotations.filter((quote) => quote.status === "NEEDS_REVIEW").length,
      confirmed: quotations.filter((quote) => quote.status === "CONFIRMED").length,
    }),
    [quotations],
  );

  const comparison = rfqs.find((r) => r.id === compareId);
  if (rfqsError || quotationsError)
    return (
      <div role="alert" className="p-6">
        Could not verify RFQs and quotes.{" "}
        <Button
          onClick={() => {
            void reloadrfqs();
            void reloadquotations();
          }}
        >
          Retry
        </Button>
      </div>
    );
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1">
          <h1 className="text-xl font-semibold">RFQs and quotations</h1>
          <p className="text-sm text-muted-foreground">
            Invite suppliers, capture responses, and confirm commercial decisions.
          </p>
        </div>
        <PermissionGate permission="procurement.edit">
          {" "}
          <Button onClick={() => setRfqOpen(true)}>
            <Plus className="h-4 w-4" /> New RFQ
          </Button>
        </PermissionGate>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label="Open RFQs"
          value={rfqs.filter((rfq) => !["CLOSED", "CANCELLED"].includes(rfq.status)).length}
        />
        <Stat label="Quotations awaiting review" value={totals.awaiting} />
        <Stat label="Confirmed quotations" value={totals.confirmed} />
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>RFQ</TableHead>
              <TableHead>Purchase request</TableHead>
              <TableHead>Suppliers</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rfqsLoading ? (
              <LoadingRow span={6} />
            ) : rfqs.length === 0 ? (
              <EmptyRow span={6} label="No RFQs recorded" />
            ) : (
              rfqs.map((rfq) => (
                <TableRow key={rfq.id}>
                  <TableCell className="font-medium">{rfq.rfq_number}</TableCell>
                  <TableCell>{rfq.purchase_request?.request_number ?? "—"}</TableCell>
                  <TableCell>
                    {rfq.vendors?.map((entry) => entry.vendor?.name ?? "Supplier").join(", ") ||
                      "—"}
                  </TableCell>
                  <TableCell>{rfq.response_due_date ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{label(rfq.status)}</Badge>
                  </TableCell>
                  <TableCell>
                    <Button
                      className="mr-2"
                      variant="outline"
                      size="sm"
                      disabled={quotationsLoading}
                      onClick={() => setCompareId(rfq.id)}
                    >
                      Compare quotes
                    </Button>{" "}
                    <PermissionGate permission="procurement.edit" fallback="Read only">
                      <Button
                        disabled={!canQuote(rfq.status)}
                        size="sm"
                        variant="outline"
                        onClick={() => setQuoteFor(rfq)}
                      >
                        <FileText className="h-4 w-4" /> Record quotation
                      </Button>
                    </PermissionGate>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
      <div className="pt-2">
        <h2 className="text-lg font-semibold">Supplier quotations</h2>
        <p className="text-sm text-muted-foreground">
          Line totals support a quick commercial comparison before confirmation.
        </p>
      </div>
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quotation</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>RFQ</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Valid until</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quotationsLoading ? (
              <LoadingRow span={7} />
            ) : quotations.length === 0 ? (
              <EmptyRow span={7} label="No supplier quotations recorded" />
            ) : (
              quotations.map((quote) => {
                const value = subtotal(quote);

                const done = ["CONFIRMED", "REJECTED", "EXPIRED"].includes(quote.status);
                return (
                  <TableRow key={quote.id}>
                    <TableCell className="font-medium">
                      {quote.quotation_number}
                      <div className="text-xs text-muted-foreground">
                        {quote.source_file_path ? (
                          <PermissionGate permission="documents.view" fallback="Original linked">
                            <DownloadQuoteOriginal quote={quote} actorId={actorId} />
                          </PermissionGate>
                        ) : quote.rfq_id && quote.status === "NEEDS_REVIEW" ? (
                          <PermissionGate
                            permission="procurement.edit"
                            fallback="No original linked"
                          >
                            <PermissionGate
                              permission="documents.view"
                              fallback="No original linked"
                            >
                              <QuoteOriginal quote={quote} />
                            </PermissionGate>
                          </PermissionGate>
                        ) : (
                          "No original linked"
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{quote.vendor?.name ?? "—"}</TableCell>
                    <TableCell>{quote.rfq?.rfq_number ?? "Direct"}</TableCell>
                    <TableCell>{value}</TableCell>
                    <TableCell>{quote.valid_until ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant={quote.status === "REJECTED" ? "destructive" : "secondary"}>
                        {label(quote.status)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {quote.status === "CONFIRMED" && quote.rfq_id && quote.source_file_path ? (
                        <PermissionGate permission="procurement.edit" fallback="Confirmed">
                          <PermissionGate permission="documents.view" fallback="Confirmed">
                            <QuoteOrder quote={quote} />
                          </PermissionGate>
                        </PermissionGate>
                      ) : done ? (
                        "Reviewed"
                      ) : quote.status !== "NEEDS_REVIEW" ? (
                        "Awaiting review"
                      ) : !quote.source_file_path ? (
                        "Original required"
                      ) : (
                        <PermissionGate permission="documents.view" fallback="Read only">
                          <QuoteDecision quote={quote} actorId={actorId} />
                        </PermissionGate>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Card>
      {rfqOpen && (
        <PermissionGate permission="procurement.edit">
          {" "}
          <CreateRfqDialog
            actorId={actorId}
            linked={request}
            open
            onOpenChange={(open) => {
              setRfqOpen(open);
              if (!open && request) void navigate({ search: {}, replace: true });
            }}
            onCreated={() => qc.invalidateQueries({ queryKey: ["rfqs"] })}
          />
        </PermissionGate>
      )}
      {comparison && (
        <QuoteComparison rfq={comparison} quotes={quotations} onClose={() => setCompareId("")} />
      )}
      {quoteFor && (
        <PermissionGate permission="procurement.edit">
          <CreateQuotationDialog
            key={quoteFor.id}
            rfq={rfqs.find((r) => r.id === quoteFor.id) ?? null}
            onOpenChange={(open) => {
              if (!open) setQuoteFor(null);
            }}
            onCreated={() => {
              void qc.invalidateQueries({ queryKey: ["quotations"] });
              void qc.invalidateQueries({ queryKey: ["rfqs"] });
            }}
          />
        </PermissionGate>
      )}
    </div>
  );
}

export function CreateRfqDialog({
  actorId,
  linked,
  open,
  onOpenChange,
  onCreated,
}: {
  actorId: string;
  linked?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [requestId, setRequestId] = useState(linked ?? "");
  const [dueDate, setDueDate] = useState("");
  const [terms, setTerms] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const [vendorIds, setVendorIds] = useState<string[]>([]);
  const approved = useQuery({
    queryKey: ["approved_purchase_requests", actorId, linked],
    queryFn: () =>
      readInventoryPages<{ id: string; request_number: string }>(async (from, to) => {
        let q = supabase
          .from("purchase_requests")
          .select("id,request_number", { count: "exact" })
          .eq("status", "APPROVED");
        if (linked) q = q.eq("id", linked);
        const page = await q.order("created_at", { ascending: false }).order("id").range(from, to);
        if (page.error) throw page.error;
        return page;
      }),
  });
  const requests = approved.data ?? [];
  const suppliers = useQuery({
    queryKey: ["vendors", actorId, "rfq-approved"],
    queryFn: () =>
      readInventoryPages<{ id: string; name: string }>(async (from, to) => {
        const page = await supabase
          .from("vendors")
          .select("id,name", { count: "exact" })
          .eq("is_active", true)
          .eq("supplier_status", "APPROVED")
          .order("name")
          .order("id")
          .range(from, to);
        if (page.error) throw page.error;
        return page;
      }),
  });
  const vendors = suppliers.data ?? [];
  const busy = approved.isFetching || suppliers.isFetching;
  const failed = approved.isError || suppliers.isError;
  const missing = !!requestId && !requests.some((r) => r.id === requestId);
  const stale = vendorIds.some((id) => !vendors.some((v) => v.id === id));
  const mutation = useMutation({
    mutationFn: () =>
      createRfq({
        data: {
          requestKey,
          purchaseRequestId: requestId || null,
          responseDueDate: dueDate || null,
          terms: terms || null,
          vendorIds,
        },
      }),
    onSuccess: () => {
      toast.success("RFQ created");
      onCreated();
      onOpenChange(false);
      setRequestId("");
      setDueDate("");
      setTerms("");
      setVendorIds([]);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const toggleVendor = (id: string) =>
    setVendorIds((items) =>
      items.includes(id) ? items.filter((item) => item !== id) : [...items, id],
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>New RFQ</DialogTitle>
          <DialogDescription>
            Link approved demand and invite one or more approved active suppliers.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label>Approved purchase request</Label>
            {busy ? (
              <p>Checking approval…</p>
            ) : failed ? (
              <p role="alert">Unable to verify request or suppliers. Close and retry.</p>
            ) : missing ? (
              <p role="alert">Request is no longer approved or accessible.</p>
            ) : stale ? (
              <p role="alert">Supplier eligibility changed. Close and retry.</p>
            ) : null}
            {linked ? (
              <p>{requests.find((r) => r.id === linked)?.request_number}</p>
            ) : (
              <Select
                value={requestId || "__none"}
                onValueChange={(value) => setRequestId(value === "__none" ? "" : value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Optional request" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">No linked request</SelectItem>
                  {requests.map((request) => (
                    <SelectItem key={request.id} value={request.id}>
                      {request.request_number}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="grid gap-2">
            <Label>Response due date</Label>
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>Invited suppliers</Label>
            <div className="grid max-h-40 gap-2 overflow-y-auto rounded-md border p-3">
              {vendors.map((vendor) => (
                <label key={vendor.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={vendorIds.includes(vendor.id)}
                    onChange={() => toggleVendor(vendor.id)}
                  />
                  {vendor.name}
                </label>
              ))}
              {!busy && !failed && vendors.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No approved active suppliers available.
                </p>
              )}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Terms</Label>
            <Textarea
              value={terms}
              onChange={(event) => setTerms(event.target.value)}
              placeholder="Commercial, technical, and delivery requirements"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={busy || failed || missing || stale || !vendorIds.length || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            <Send className="h-4 w-4" /> Create RFQ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CreateQuotationDialog({
  rfq,
  onOpenChange,
  onCreated,
}: {
  rfq: Rfq | null;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [vendorId, setVendorId] = useState("");
  const [quotedAt, setQuotedAt] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const [currency, setCurrency] = useState("INR");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [lines, setLines] = useState<QuoteLine[]>([
    {
      mpn: "",
      description: "",
      quantity: 1,
      unit_price: "",
      moq: "",
      lead_time_days: "",
      notes: "",
    },
  ]);
  const allowedVendors = (rfq?.vendors ?? []).filter(
    (v) => canQuote(v.status) && v.vendor?.is_active && v.vendor.supplier_status === "APPROVED",
  );
  const selected = allowedVendors.some((v) => v.vendor_id === vendorId);
  const parsed = quotationInput.safeParse({
    requestKey,
    currency,
    rfqId: rfq?.id ?? null,
    vendorId,
    quotedAt: quotedAt || null,
    validUntil: validUntil || null,
    leadTimeDays: leadTimeDays ? Number(leadTimeDays) : null,
    paymentTerms: paymentTerms || null,
    items: lines.map((line) => ({
      mpn: line.mpn || null,
      description: line.description || null,
      quantity: Number(line.quantity),
      unit_price: line.unit_price,
      moq: line.moq ? Number(line.moq) : null,
      lead_time_days: line.lead_time_days ? Number(line.lead_time_days) : null,
      notes: line.notes || null,
    })),
  });
  const mutation = useMutation({
    mutationFn: () => {
      if (!parsed.success || !selected || !rfq || !canQuote(rfq.status))
        throw new Error("Review the quotation and supplier.");
      return createQuotation({ data: parsed.data });
    },

    onSuccess: () => {
      toast.success("Supplier quotation recorded for review");
      onCreated();
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const update = (index: number, patch: Partial<QuoteLine>) =>
    setLines((current) =>
      current.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)),
    );
  return (
    <Dialog open={Boolean(rfq)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record supplier quotation</DialogTitle>
          <DialogDescription>{rfq ? `Response for ${rfq.rfq_number}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-2 sm:col-span-2">
            <Label>Supplier</Label>
            <Select value={vendorId} onValueChange={setVendorId}>
              <SelectTrigger>
                <SelectValue placeholder="Select supplier" />
              </SelectTrigger>
              <SelectContent>
                {allowedVendors.map((entry) => (
                  <SelectItem key={entry.vendor_id} value={entry.vendor_id}>
                    {entry.vendor?.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="quote-currency">Currency</Label>
            <Input
              id="quote-currency"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </div>
          <div className="grid gap-2">
            <Label>Quoted on</Label>
            <Input
              type="date"
              value={quotedAt}
              onChange={(event) => setQuotedAt(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>Valid until</Label>
            <Input
              type="date"
              value={validUntil}
              onChange={(event) => setValidUntil(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label>Overall lead time (days)</Label>
            <Input
              type="number"
              min="0"
              value={leadTimeDays}
              onChange={(event) => setLeadTimeDays(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="quote-terms">Payment terms</Label>
            <Input
              id="quote-terms"
              value={paymentTerms}
              onChange={(event) => setPaymentTerms(event.target.value)}
              placeholder="e.g. 30 days net"
            />
          </div>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>MPN</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Unit price</TableHead>
                <TableHead>MOQ</TableHead>
                <TableHead>Lead days</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line, index) => (
                <TableRow key={index}>
                  <TableCell>
                    <Input
                      value={line.mpn}
                      onChange={(event) => update(index, { mpn: event.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      value={line.description}
                      onChange={(event) => update(index, { description: event.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(event) => update(index, { quantity: Number(event.target.value) })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unit_price}
                      onChange={(event) =>
                        update(index, {
                          unit_price: event.target.value === "" ? "" : Number(event.target.value),
                        })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="1"
                      value={line.moq}
                      onChange={(event) => update(index, { moq: event.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      min="0"
                      value={line.lead_time_days}
                      onChange={(event) => update(index, { lead_time_days: event.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remove quotation line"
                      disabled={lines.length === 1}
                      onClick={() =>
                        setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            setLines((current) => [
              ...current,
              {
                mpn: "",
                description: "",
                quantity: 1,
                unit_price: "",
                moq: "",
                lead_time_days: "",
                notes: "",
              },
            ])
          }
        >
          <Plus className="h-4 w-4" /> Add line
        </Button>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {!rfq || !canQuote(rfq.status) ? (
            <p role="alert">RFQ is unavailable for quotations.</p>
          ) : !allowedVendors.length ? (
            <p role="alert">No approved invited supplier is available.</p>
          ) : !selected ? (
            <p>Select an invited supplier.</p>
          ) : !parsed.success ? (
            <p role="alert">
              {lines.some((l) => l.unit_price === "")
                ? "Enter a unit price for each item."
                : parsed.error.issues[0]?.message}
            </p>
          ) : null}
          <Button
            disabled={
              !rfq || !canQuote(rfq.status) || !selected || !parsed.success || mutation.isPending
            }
            onClick={() => mutation.mutate()}
          >
            <Send className="h-4 w-4" /> Save quotation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label: text, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-muted-foreground">{text}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </Card>
  );
}
function label(value: string) {
  return value.replaceAll("_", " ");
}
function LoadingRow({ span }: { span: number }) {
  return (
    <TableRow>
      <TableCell colSpan={span} className="py-10 text-center text-muted-foreground">
        Loading…
      </TableCell>
    </TableRow>
  );
}
function EmptyRow({ span, label: text }: { span: number; label: string }) {
  return (
    <TableRow>
      <TableCell colSpan={span} className="py-10 text-center text-muted-foreground">
        {text}
      </TableCell>
    </TableRow>
  );
}
