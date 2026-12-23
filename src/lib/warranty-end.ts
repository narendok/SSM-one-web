export function warrantyEnd(dispatch: string, duration: string, unit: "months" | "days", boundary: "through" | "before") {
  const date = new Date(dispatch);
  if (!Number.isFinite(date.getTime()) || !/^[1-9]\d*$/.test(duration)) return null;
  const count = Number(duration);
  if (!Number.isSafeInteger(count)) return null;
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (unit === "months") {
    const day = end.getUTCDate();
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + count);
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0));
    end.setUTCDate(Math.min(day, last.getUTCDate()));
  } else {
    end.setUTCDate(end.getUTCDate() + count);
  }
  if (boundary === "before") end.setUTCDate(end.getUTCDate() - 1);
  if (!Number.isFinite(end.getTime()) || end.getUTCFullYear() > 9999) return null;
  return end.toISOString().slice(0, 10);
}
