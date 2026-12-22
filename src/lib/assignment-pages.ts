type Page<T> = { data: T[] | null; count: number | null };

export async function readAssignments<T extends { id: string }>(
  load: (from: number, to: number) => Promise<Page<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let expected: number | undefined;
  do {
    const { data, count } = await load(rows.length, rows.length + 249);
    if (!data || count === null || (expected !== undefined && count !== expected)
      || rows.length + data.length > count || (!data.length && rows.length < count)) {
      throw new Error("Incomplete assignment list. Refresh before returning materials.");
    }
    expected = count;
    for (const row of data) {
      if (seen.has(row.id)) throw new Error("Assignments changed. Refresh and retry.");
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < expected);
  return rows;
}
