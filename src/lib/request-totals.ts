import { readRegisterPages } from "./register-pages";

type Row = { id: string; amount: number | string; currency: string };
export async function requestTotals(load: Parameters<typeof readRegisterPages<Row>>[1]) {
  const { data } = await readRegisterPages<Row>("expense requests", load);
  const sums = new Map<string, number>();
  for (const { amount, currency } of data) {
    if (!/^[A-Z]{3}$/.test(currency) || !/^\d+(\.\d{1,2})?$/.test(String(amount)))
      throw new Error("Check expense amounts and currencies");
    const [whole, fraction = ""] = String(amount).split(".");
    const value = (sums.get(currency) ?? 0) + Number(whole + fraction.padEnd(2, "0"));
    if (!Number.isSafeInteger(value)) throw new Error("Expense total exceeds supported precision");
    sums.set(currency, value);
  }
  const amounts = [...sums].sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, cents]): [string, number] => [currency, cents / 100]);
  return { count: data.length, amounts };
}
