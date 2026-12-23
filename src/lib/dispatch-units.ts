import { readInventoryPages } from "./assignment-pages";
import { supabase } from "@/integrations/supabase/client";

type Unit = {
  production_unit_id: string;
  unit: { serial_number: string } | null;
  shipped_hw_revision?: string | null;
  shipped_fw_revision?: string | null;
  shipped_eol_id?: string | null;
};

export const dispatchUnitColumns = (snapshot: boolean) =>
  "production_unit_id,unit:production_units(serial_number)" +
  (snapshot ? ",shipped_hw_revision,shipped_fw_revision,shipped_eol_id" : "");

// A parent page count says nothing about limits applied to each embedded child list.
export async function completeDispatchUnits<
  T extends {
    id: string;
    unit_count: { count: number }[];
    units: Unit[];
  },
>(shipments: T[], snapshot: boolean) {
  const result: Array<Omit<T, "units"> & { units: Unit[] }> = [];
  for (const shipment of shipments) {
    const expected = shipment.unit_count?.[0]?.count;
    if (!Number.isSafeInteger(expected) || expected < 0 || shipment.units.length > expected)
      throw new Error("Dispatch unit count unavailable. Refresh and retry.");
    const units =
      shipment.units.length === expected
        ? shipment.units
        : await readInventoryPages<Unit & { id: string }>(async (start, end) => {
            const { data, count, error } = await supabase
              .from("production_dispatch_units")
              .select("id," + dispatchUnitColumns(snapshot), { count: "exact" })
              .eq("dispatch_id", shipment.id)
              .order("id")
              .range(start, end);
            if (error) throw error;
            if (count !== expected) throw new Error("Dispatch changed. Refresh and retry.");
            return { data: data as unknown as Array<Unit & { id: string }> | null, count };
          });
    if (new Set(units.map((line) => line.production_unit_id)).size !== expected)
      throw new Error("Inconsistent dispatch units. Refresh and retry.");
    result.push({ ...shipment, units });
  }
  return result;
}
