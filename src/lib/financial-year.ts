/** Inclusive fiscal year dates in the local calendar. Month is 1–12. */
export function financialYearRange(startMonth: number, yearOffset = 0, now = new Date()) {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12 || !Number.isInteger(yearOffset)) {
    throw new Error("Invalid financial year");
  }
  const year = now.getFullYear() - (now.getMonth() + 1 < startMonth ? 1 : 0) + yearOffset;
  const date = (y: number, m: number, d: number) =>
    String(y) + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  const end = new Date(year + 1, startMonth - 1, 0);
  return { from: date(year, startMonth, 1), through: date(end.getFullYear(), end.getMonth() + 1, end.getDate()) };
}
