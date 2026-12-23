import { requestTotals } from "@/lib/request-totals";
import { financialYearRange } from "@/lib/financial-year";
import { useState } from "react";
import { z } from "zod";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { departmentDashboardKey } from "@/lib/department-dashboard";
import { formatMoney } from "@/lib/procurement";
import { createExpense } from "@/lib/phase6.functions";
import { PermissionGate } from "@/components/PermissionGate";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
export const Route = createFileRoute("/_authenticated/finance/expenses")({
  validateSearch: (search: Record<string, unknown>) => ({
    expense: z.string().uuid().optional().catch(undefined).parse(search.expense),
    project: z.string().uuid().optional().catch(undefined).parse(search.project),
  }) as { expense?: string; project?: string },
  component: ExpensesPage,
});

const expensePageSize = 50;

function ExpensesPage() {
  const { user } = useAuth();
  const { expense, project } = Route.useSearch();
  return user ? <ExpenseRegister key={`${user.id}:${expense ?? "all"}:${project ?? "all"}`} actorId={user.id} expenseId={expense} projectId={project} /> : null;
}

function ExpenseRegister({ actorId, expenseId, projectId }: { actorId: string; expenseId?: string; projectId?: string }) {
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [fiscalMonth, setFiscalMonth] = useState(4);
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [classification, setClassification] = useState("");
  const [status, setStatus] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const invalidRange = Boolean(from && through && from > through);
  const qc = useQueryClient();
  function filteredRequests<T extends string>(columns: T) {
      let query = supabase
        .from("quick_expenses")
        .select(
          columns,
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      if (expenseId) query = query.eq("id", expenseId);
      if (projectId) query = query.eq("project_id", projectId);
      if (mineOnly) query = query.eq("requester_id", actorId);
      if (from) query = query.gte("created_at", new Date(`${from}T00:00:00`).toISOString());
      if (through) {
        const nextDay = new Date(`${through}T00:00:00`);
        nextDay.setDate(nextDay.getDate() + 1);
        query = query.lt("created_at", nextDay.toISOString());
      }
      if (classification) query = query.eq("is_rd", classification === "rd");
      const exactStatus = status.trim();
      if (exactStatus) query = query.ilike("status", exactStatus.replace(/[\\%_]/g, (character) => "\\" + character));
      return query;
  }
  const totals = useQuery({
    queryKey: ["quick_expenses", actorId, "filtered-totals", projectId, from, through, classification, status, mineOnly],
    enabled: !invalidRange && !expenseId,
    queryFn: () => requestTotals((start, end) =>
      filteredRequests("id,amount,currency").range(start, end)),
  });
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["quick_expenses", actorId, expenseId ?? "all", projectId ?? "all", from, through, classification, status, mineOnly, page],
    enabled: !invalidRange,
    queryFn: async () => {
      const query = filteredRequests("id,expense_number,category,description,amount,currency,status,is_rd,created_at,finance_reviewed_at,project_id,department_id,project:projects!quick_expenses_project_id_fkey(code,name),department:departments!quick_expenses_department_id_fkey(code,name)").range(page * expensePageSize, (page + 1) * expensePageSize - 1);
      const { data, count, error } = await query;
      if (error) throw error;
      return { expenses: data ?? [], count };
    },
  });
  const managerRoute = useQuery({
    queryKey: ["expense-manager-route", actorId, expenseId],
    enabled: Boolean(expenseId && !isError && data?.expenses.length === 1),
    queryFn: async () => {
      type ManagerRoute = { manager_name: string | null; route_status: string };
      const client = supabase as unknown as {
        rpc(name: "get_expense_manager_route", args: { p_expense: string }): PromiseLike<{
          data: ManagerRoute[] | null; error: { message: string } | null;
        }>;
      };
      const { data: route, error } = await client.rpc("get_expense_manager_route", { p_expense: expenseId! });
      if (error) throw error;
      return route?.[0] ?? null;
    },
  });
  const expenses = data?.expenses ?? [];
  const totalCount = data?.count;
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-center">
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Expense requests</h1>
          <p className="text-sm text-muted-foreground">
            Submit R&D and operational expenses for approval and finance processing.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> New expense
        </Button>
      </div>
      {expenseId && (
        <Button asChild variant="link" className="px-0">
          <Link to="/finance/expenses" search={{ expense: undefined, project: projectId }}>Show all expense requests</Link>
        </Button>
      )}
      {projectId && !expenseId && <div className="flex items-center gap-2 text-sm">
        <span>Filtered to the selected project</span>
        <Button asChild variant="link"><Link to="/finance/expenses" search={{ expense: undefined, project: undefined }}>Show all projects</Link></Button>
      </div>}
      {expenseId && !isError && expenses.length === 1 && (
        <div className="text-sm text-muted-foreground">
          {managerRoute.isPending && <p>Checking reporting manager…</p>}
          {managerRoute.isError && <p role="alert">Reporting manager could not be verified.{" "}
            <Button type="button" variant="link" onClick={() => void managerRoute.refetch()}>Retry</Button>
          </p>}
          {!managerRoute.isError && managerRoute.data && (
            <p>Reporting manager{" "}
              {managerRoute.data.route_status === "ASSIGNED"
                ? managerRoute.data.manager_name || "Assigned"
                : managerRoute.data.route_status === "NOT_ASSIGNED" ? "Not assigned"
                  : managerRoute.data.route_status === "SELF_ASSIGNED" ? "Assignment needs correction"
                    : "Unavailable"}
            </p>
          )}
        </div>
      )}
      {!expenseId && <ExpenseReviewQueue actorId={actorId} />}
      {expenseId && !isError && expenses.length === 1 && <ExpenseReview expenseId={expenseId} actorId={actorId} />}
      {expenseId && !isError && expenses.length === 1 && <ExpenseSettlement expenseId={expenseId} actorId={actorId} /> }
      {!expenseId && <Card className="space-y-3 p-4">
        <h2 className="font-medium">Financial year period</h2>
        <p className="text-sm text-muted-foreground">Choose the fiscal start month to filter the register and review approved and paid totals.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">Start month{" "}
            <select className="rounded border bg-background p-2" value={fiscalMonth} onChange={event => setFiscalMonth(Number(event.target.value))}>
              {Array.from({length:12}, (_, i) => <option key={i} value={i + 1}>{new Date(2024, i, 1).toLocaleString("en", {month:"long"})}</option>)}
            </select>
          </label>
          {[0, -1].map(offset => <Button key={offset} variant="outline" onClick={() => {
            const range = financialYearRange(fiscalMonth, offset);
            setFrom(range.from); setThrough(range.through); setPage(0);
          }}>{offset === 0 ? "Current financial year" : "Previous financial year"}</Button>)}
        </div>
      </Card>}
      {!expenseId && <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="expense-from">Created from</Label>
          <Input
            id="expense-from"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(0);
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="expense-through">Created through</Label>
          <Input
            id="expense-through"
            type="date"
            value={through}
            onChange={(event) => {
              setThrough(event.target.value);
              setPage(0);
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="expense-classification">Classification</Label>
          <select
            id="expense-classification"
            className="block h-9 rounded-md border bg-background px-3 text-sm"
            value={classification}
            onChange={(event) => {
              setClassification(event.target.value);
              setPage(0);
            }}
          >
            <option value="">All classifications</option>
            <option value="rd">R&D</option>
            <option value="operational">Operational</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="expense-status">Status</Label>
          <Input
            id="expense-status"
            placeholder="Exact status"
            maxLength={48}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(0);
            }}
          />
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={mineOnly} onChange={(event) => {
            setMineOnly(event.target.checked);
            setPage(0);
          }} />
          My requests only
        </label>
        {(from || through || classification || status || mineOnly) && (
          <Button
            variant="outline"
            onClick={() => {
              setFrom("");
              setThrough("");
              setClassification("");
              setStatus("");
              setMineOnly(false);
              setPage(0);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>}
      {!expenseId && !invalidRange && from && through && (
        <PermissionGate permission="finance.edit"><ExpensePeriodTotals actorId={actorId} from={from} through={through} /></PermissionGate>
      )}
      {!expenseId && !invalidRange && (
        <Card className="space-y-2 p-4">
          <h2 className="font-medium">Requested amounts across all matching pages</h2>
          <p className="text-sm text-muted-foreground">Includes every matching status, including rejected requests. These amounts do not measure payments.</p>
          {totals.isPending ? <p role="status">Calculating totals…</p> :
            totals.isError || (totalCount != null && totals.data.count !== totalCount) ?
              <p role="alert">Matching totals unavailable. <Button variant="link" onClick={() => { void totals.refetch(); void refetch(); }}>Retry</Button></p> :
              <div><p>{totals.data.count} matching requests</p>
                <ul>{totals.data.amounts.map(([currency, value]) =>
                  <li key={currency}>{formatMoney(value, currency)}</li>)}</ul>
              </div>}
        </Card>
      )}
      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Expense</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Classification</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Project / department</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Finance reviewed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invalidRange ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  The through date must be on or after the from date.
                </TableCell>
              </TableRow>
            ) : isPending || isError ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  {isPending ? (
                    "Loading expense requests…"
                  ) : (
                    <>
                      Expense requests could not be loaded.{" "}
                      <Button variant="link" onClick={() => void refetch()}>
                        Retry
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ) : expenses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  {expenseId ? "This expense request is unavailable." : from || through || classification || status || mineOnly
                    ? "No expense requests match these filters."
                    : "No expense requests yet"}
                </TableCell>
              </TableRow>
            ) : (
              expenses.map((expense) => (
                <TableRow key={expense.id}>
                  <TableCell className="font-medium">
                    {expenseId ? expense.expense_number : (
                      <Link className="underline underline-offset-2" to="/finance/expenses" search={{ expense: expense.id }}>
                        {expense.expense_number}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>{expense.category}</TableCell>
                  <TableCell>{expense.is_rd ? "R&D" : "Operational"}</TableCell>
                  <TableCell>{expense.description}</TableCell>
                  <TableCell>
                    <p>{expense.project?.name ?? (expense.project_id ? "Project unavailable" : "No project")}</p>
                    <p className="text-xs text-muted-foreground">
                      {expense.department?.name ?? (expense.department_id ? "Department unavailable" : "No department")}
                    </p>
                  </TableCell>
                  <TableCell className="text-right">
                    {formatMoney(expense.amount, expense.currency)}
                  </TableCell>
                  <TableCell>{expense.status}</TableCell>
                  <TableCell>{new Date(expense.created_at).toLocaleDateString("en-IN")}</TableCell>
                  <TableCell>
                    {expense.finance_reviewed_at
                      ? new Date(expense.finance_reviewed_at).toLocaleDateString("en-IN")
                      : "—"}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
      {!invalidRange &&
        !isPending &&
        !isError &&
        (page > 0 || (totalCount ?? 0) > expensePageSize) && (
          <nav aria-label="Expense request pages" className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {page + 1}
              {totalCount != null
                ? ` of ${Math.max(1, Math.ceil(totalCount / expensePageSize))}`
                : ""}
            </span>
            <Button
              variant="outline"
              disabled={(page + 1) * expensePageSize >= (totalCount ?? 0)}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </nav>
        )}
      <ExpenseDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={(id) => {
          void qc.invalidateQueries({ queryKey: ["quick_expenses"] });
          void qc.invalidateQueries({ queryKey: ["project-expense-summary"] });
          void qc.invalidateQueries({ queryKey: departmentDashboardKey("finance") });
          void navigate({ search: { expense: id } });
        }}
      />
    </div>
  );
}
function ExpenseDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [projectId, setProjectId] = useState("");
  const projects = useQuery({
    queryKey: ["expense-project-options"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.from("projects").select("id,code,name")
        .eq("status", "active").order("code");
      if (error) throw error;
      return data ?? [];
    },
  });
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [isResearch, setIsResearch] = useState(false);
  const valid = Boolean(
    category.trim() && description.trim() && Number.isFinite(Number(amount)) && Number(amount) > 0,
  );
  const mutation = useMutation({
    mutationFn: () =>
      createExpense({ data: { category, description, amount: Number(amount), is_rd: isResearch, project_id: projectId || null } }),
    onSuccess: (expense) => {
      toast.success(`Expense ${expense.expense_number} submitted`);
      onCreated(expense.id);
      onOpenChange(false);
      setProjectId("");
      setCategory("");
      setDescription("");
      setAmount("");
      setIsResearch(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New expense request</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="expense-project">Project (optional)</Label>
            <select id="expense-project" className="rounded border bg-background p-2" value={projectId}
              disabled={projects.isPending || projects.isError} onChange={event => setProjectId(event.target.value)}>
              <option value="">No project</option>
              {projects.data?.map(project => <option key={project.id} value={project.id}>{project.code} · {project.name}</option>)}
            </select>
            {projects.isError && <p role="alert">Projects unavailable. <Button variant="link" onClick={() => void projects.refetch()}>Retry</Button></p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="expense-category">Category</Label>
            <Input
              id="expense-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Prototype material, travel, lab consumable…"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="expense-description">Description</Label>
            <Textarea
              id="expense-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="expense-amount">Amount (INR, tax-inclusive)</Label>
            <Input
              id="expense-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isResearch}
              onChange={(event) => setIsResearch(event.target.checked)}
            />{" "}
            R&D expense
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={mutation.isPending || !valid} onClick={() => mutation.mutate()}>
            Submit expense
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ExpenseReviewStage = "MANAGER" | "FINANCE";
type ExpenseDecision = "APPROVED" | "REJECTED";

function ExpenseReview({ expenseId, actorId }: { expenseId: string; actorId: string }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  type Review = {
    manager_decision: ExpenseDecision | null;
    finance_decision: ExpenseDecision | null;
    next_stage: ExpenseReviewStage | null;
  };
  const client = supabase as unknown as {
    rpc(name: "get_expense_review", args: { p_expense: string }): PromiseLike<{
      data: Review[] | null; error: { message: string } | null;
    }>;
    rpc(name: "record_expense_review", args: {
      p_expense: string; p_stage: ExpenseReviewStage; p_decision: ExpenseDecision; p_note: string;
    }): PromiseLike<{ data: string | null; error: { message: string } | null }>;
  };
  const review = useQuery({
    queryKey: ["expense-review", actorId, expenseId],
    queryFn: async () => {
      const { data, error } = await client.rpc("get_expense_review", { p_expense: expenseId });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  const decision = useMutation({
    mutationFn: async (choice: ExpenseDecision) => {
      const stage = review.data?.next_stage;
      if (!stage) throw new Error("No expense review is currently assigned to you.");
      const { data, error } = await client.rpc("record_expense_review", {
        p_expense: expenseId, p_stage: stage, p_decision: choice, p_note: note.trim(),
      });
      if (error || data !== expenseId) throw new Error(error?.message ?? "The expense decision could not be confirmed.");
    },
    onSuccess: async () => {
      setNote("");
      await Promise.all([
        review.refetch(),
        qc.invalidateQueries({ queryKey: ["my-expense-reviews"] }),
        qc.invalidateQueries({ queryKey: ["project-expense-summary"] }),
        qc.invalidateQueries({ queryKey: ["quick_expenses"] }),
        qc.invalidateQueries({ queryKey: departmentDashboardKey("finance") }),
        qc.invalidateQueries({ queryKey: ["finance-expense-period-totals"] }),
      ]);
      toast.success("Expense review recorded");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (review.isPending) return <p className="text-sm text-muted-foreground">Checking approval status…</p>;
  if (review.isError) return <p role="alert" className="text-sm text-destructive">
    Approval status could not be loaded. <Button variant="link" onClick={() => void review.refetch()}>Retry</Button>
  </p>;
  if (!review.data) return null;

  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-medium">Expense reviews</h2>
      <dl className="grid grid-cols-2 gap-1 text-sm">
        <dt>Manager</dt><dd>{review.data.manager_decision ?? "Pending"}</dd>
        <dt>Finance</dt><dd>{review.data.finance_decision ?? (review.data.manager_decision === "REJECTED" ? "Not required" : "Pending")}</dd>
      </dl>
      {review.data.next_stage && (
        <>
          <Label htmlFor="expense-review-note">{review.data.next_stage === "MANAGER" ? "Manager" : "Finance"} decision note</Label>
          <Textarea id="expense-review-note" maxLength={2000} value={note}
            onChange={(event) => setNote(event.target.value)} disabled={decision.isPending} />
          <div className="flex gap-2">
            <Button variant="outline" disabled={decision.isPending || !note.trim()} onClick={() => decision.mutate("REJECTED")}>Reject</Button>
            <Button disabled={decision.isPending || !note.trim()} onClick={() => decision.mutate("APPROVED")}>Approve</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function ExpenseReviewQueue({ actorId }: { actorId: string }) {
  const [page, setPage] = useState(0);
  const size = 20;
  type AssignedReview = { expense_id: string; expense_number: string; next_stage: ExpenseReviewStage };
  const queue = useQuery({
    queryKey: ["my-expense-reviews", actorId, page],
    queryFn: async () => {
      const client = supabase as unknown as {
        rpc(name: "list_my_expense_reviews", args: { p_offset: number }): PromiseLike<{
          data: AssignedReview[] | null; error: { code?: string; message: string } | null;
        }>;
      };
      const { data, error } = await client.rpc("list_my_expense_reviews", { p_offset: page * size });
      if (error?.code === "PGRST202") return [];
      if (error) throw error;
      return data ?? [];
    },
  });
  if (queue.isPending) return <p className="text-sm text-muted-foreground">Checking assigned expense reviews…</p>;
  if (queue.isError) return <p role="alert">Assigned expense reviews could not be loaded. <Button variant="link" onClick={() => void queue.refetch()}>Retry</Button></p>;
  const rows = queue.data ?? [];
  if (!rows.length && !page) return null;
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-medium">My expense reviews</h2>
      <ul className="space-y-1 text-sm">
        {rows.slice(0, size).map((row) => (
          <li key={row.expense_id}>
            <Link className="underline underline-offset-2" to="/finance/expenses" search={{ expense: row.expense_id }}>
              {row.expense_number}
            </Link>{" "}
            <span className="text-muted-foreground">{row.next_stage === "MANAGER" ? "Manager review" : "Finance review"}</span>
          </li>
        ))}
      </ul>
      {(page > 0 || rows.length > size) && <nav aria-label="Assigned review pages" className="flex gap-2">
        <Button variant="outline" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={rows.length <= size} onClick={() => setPage(page + 1)}>Next</Button>
      </nav>}
    </Card>
  );
}

function ExpenseSettlement({ expenseId, actorId }: { expenseId: string; actorId: string }) {
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");
  const qc = useQueryClient();
  type Settlement = {
    settled_on: string | null; payment_reference: string | null;
    amount: number | null; currency: string | null; can_record: boolean;
  };
  const client = supabase as unknown as {
    rpc(name: "get_expense_settlement", args: { p_expense: string }): PromiseLike<{
      data: Settlement[] | null; error: { message: string } | null;
    }>;
    rpc(name: "record_expense_settlement", args: {
      p_expense: string; p_settled_on: string; p_reference: string;
    }): PromiseLike<{ data: string | null; error: { message: string } | null }>;
  };
  const settlement = useQuery({
    queryKey: ["expense-settlement", actorId, expenseId],
    queryFn: async () => {
      const { data, error } = await client.rpc("get_expense_settlement", { p_expense: expenseId });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  const post = useMutation({
    mutationFn: async () => {
      const { data, error } = await client.rpc("record_expense_settlement", {
        p_expense: expenseId, p_settled_on: date, p_reference: reference.trim(),
      });
      if (error || data !== expenseId) throw new Error(error?.message ?? "Settlement could not be confirmed.");
    },
    onSuccess: async () => {
      toast.success("Expense settlement recorded");
      await Promise.all([
        settlement.refetch(),
        qc.invalidateQueries({ queryKey: departmentDashboardKey("finance") }),
        qc.invalidateQueries({ queryKey: ["finance-expense-period-totals"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  if (settlement.isPending) return <p className="text-sm text-muted-foreground">Checking settlement…</p>;
  if (settlement.isError) return <p role="alert">Settlement information could not be loaded.{" "}
    <Button variant="link" onClick={() => void settlement.refetch()}>Retry</Button>
  </p>;
  const saved = settlement.data;
  if (!saved) return null;

  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-medium">Expense settlement</h2>
      {saved.settled_on ? (
        <dl className="grid grid-cols-2 gap-1 text-sm">
          <dt>Payment date</dt><dd>{saved.settled_on}</dd>
          <dt>Payment reference</dt><dd>{saved.payment_reference}</dd>
          <dt>Settled amount</dt><dd>{saved.amount != null && saved.currency ? formatMoney(saved.amount, saved.currency) : "Unavailable"}</dd>
        </dl>
      ) : <p className="text-sm text-muted-foreground">No settlement recorded.</p>}
      {saved.can_record && (
        <div className="grid max-w-md gap-2">
          <p className="text-sm text-muted-foreground">Record a payment already made outside the portal.</p>
          <Label htmlFor="expense-settled-on">Payment date</Label>
          <Input id="expense-settled-on" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          <Label htmlFor="expense-payment-reference">Payment reference</Label>
          <Input id="expense-payment-reference" value={reference} maxLength={200}
            onChange={(event) => setReference(event.target.value)} />
          <Button disabled={post.isPending || !date || !reference.trim()} onClick={() => post.mutate()}>
            Record settlement
          </Button>
        </div>
      )}
    </Card>
  );
}

function ExpensePeriodTotals({ actorId, from, through }: { actorId: string; from: string; through: string }) {
  type Totals = {
    currency: string; approved_count: number; approved_amount: number;
    settled_count: number; settled_amount: number;
  };
  const period = useQuery({
    queryKey: ["finance-expense-period-totals", actorId, from, through],
    queryFn: async () => {
      const client = supabase as unknown as {
        rpc(name: "get_finance_expense_period_totals", args: { p_from: string; p_through: string }): PromiseLike<{
          data: Totals[] | null; error: { message: string } | null;
        }>;
      };
      const { data, error } = await client.rpc("get_finance_expense_period_totals", { p_from: from, p_through: through });
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-medium">Expense totals for selected dates</h2>
      <p className="text-sm text-muted-foreground">
        Approvals use Finance review date (UTC). Settlements use recorded payment date. Totals are independent of page and register filters.
      </p>
      {period.isPending && <p>Loading expense totals…</p>}
      {period.isError && <p role="alert">Expense totals could not be loaded. <Button variant="link" onClick={() => void period.refetch()}>Retry</Button></p>}
      {period.isSuccess && !period.data.length && <p className="text-sm">No approvals or settlements in this period.</p>}
      {!!period.data?.length && <Table>
        <TableHeader><TableRow><TableHead>Currency</TableHead><TableHead>Approved during period</TableHead><TableHead>Paid during period</TableHead></TableRow></TableHeader>
        <TableBody>
          {period.data.map((row) => <TableRow key={row.currency}>
            <TableCell>{row.currency}</TableCell>
            <TableCell>{formatMoney(row.approved_amount, row.currency)} ({row.approved_count})</TableCell>
            <TableCell>{formatMoney(row.settled_amount, row.currency)} ({row.settled_count})</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
    </Card>
  );
}
