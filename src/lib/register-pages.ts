type RegisterPage<T> = { data: T[] | null; count: number | null; error: unknown };

// Each request uses the current user's filters and a stable ID tie-breaker.
// Advance by rows received because the server may cap pages below our requested size.
export async function readRegisterPages<T extends { id: string }>(
  label: string,
  page: (start: number, end: number) => PromiseLike<RegisterPage<T>>,
) {
  const data: T[] = [];
  const seen = new Set<string>();
  let expected: number | undefined;
  do {
    const result = await page(data.length, data.length + 249);
    const { count, data: rows } = result;
    if (result.error || !rows || count === null || !Number.isSafeInteger(count) ||
        (expected !== undefined && expected !== count) || data.length + rows.length > count ||
        (!rows.length && data.length < count)) {
      throw new Error(`Incomplete ${label}. Refresh to load the current records.`);
    }
    expected = count;
    for (const row of rows) {
      if (!row.id || seen.has(row.id)) throw new Error(`${label} changed. Refresh to reload.`);
      seen.add(row.id);
      data.push(row);
    }
  } while (data.length < expected);
  return { data };
}
