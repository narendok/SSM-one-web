export type ProjectExpense = { id: string; amount: number | string; currency: string; status: string };
/** Approval is a commitment indicator. Settled actuals require settlement records. */
export function summarizeProjectExpenses(rows: ProjectExpense[]) {
  const totals = new Map<string, { currency: string; approved: number; pending: number; count: number }>();
  for (const row of rows) {
    const amount = Number(row.amount);
    if (!row.currency || !Number.isFinite(amount) || amount < 0) throw new Error("Incomplete expense amounts");
    const total = totals.get(row.currency) ?? { currency: row.currency, approved: 0, pending: 0, count: 0 };
    total.count++;
    if (row.status === "APPROVED") total.approved += amount;
    else if (["SUBMITTED", "PENDING_MANAGER", "PENDING_FINANCE"].includes(row.status)) total.pending += amount;
    totals.set(row.currency, total);
  }
  return [...totals.values()].sort((a,b) => a.currency.localeCompare(b.currency));
}
