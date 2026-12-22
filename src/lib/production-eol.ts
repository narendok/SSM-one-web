import { supabase } from "@/integrations/supabase/client";

export async function latestEol(unitId: string) {
  // Preserve DB order, including ties. Stop only at an exact normalized EOL type.
  let offset = 0;
  let expected: number | undefined;
  for (;;) {
    const { data, error, count } = await supabase.from("production_unit_tests")
      .select("id,test_type,result,tested_at,tested_by,approved_at,approved_by,notes,measured_data", { count: "exact" })
      .eq("production_unit_id", unitId).ilike("test_type", "%EOL%")
      .order("tested_at", { ascending: false }).order("created_at", { ascending: false })
      .order("id", { ascending: false }).range(offset, offset + 24);
    if (error || !data || count === null || (expected !== undefined && count !== expected)
      || offset + data.length > count || (!data.length && offset < count)) throw new Error("Incomplete test history");
    expected = count;
    const match = data.find(row => row.test_type.replace(/^ +| +$/g, "").toUpperCase() === "EOL");
    if (match) return match;
    offset += data.length;
    if (offset === count) return null;
  }
}
