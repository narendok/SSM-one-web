import { describe, expect, it } from "vitest";
import { readAssignments } from "./assignment-pages";

describe("assignment read completeness", () => {
  it("continues after capped pages using actual offsets", async () => {
    const rows = Array.from({ length: 1003 }, (_, id) => ({ id: String(id) }));
    const result = await readAssignments(async (from, to) => {
      expect(to - from).toBe(249);
      return { data: rows.slice(from, from + 100), count: rows.length };
    });
    expect(result).toEqual(rows);
  });
  it("accepts a verified empty register", async () => {
    expect(await readAssignments(async () => ({ data: [], count: 0 }))).toEqual([]);
  });
  it.each([
    { data: [], count: 2 },
    { data: [{ id: "a" }], count: 2 },
    { data: [{ id: "b" }], count: 3 },
    { data: [{ id: "b" }], count: null },
  ])("rejects an inconsistent second page %j", async page => {
    await expect(readAssignments(async from => from ? page : { data: [{ id: "a" }], count: 2 })).rejects.toThrow();
  });
});
