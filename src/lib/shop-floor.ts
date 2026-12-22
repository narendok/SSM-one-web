export const unitResults = {
  execution: ["STARTED", "COMPLETED", "HOLD", "REWORK"],
  inspection: ["PASS", "HOLD", "FAIL", "REWORK"],
  test: ["PASS", "FAIL", "INCONCLUSIVE"],
};

export function requireUnitResult(mode: keyof typeof unitResults, result: string) {
  if (!unitResults[mode].includes(result)) throw new Error("Select a valid " + mode + " result.");
}

export function shopFloorError(message: string) {
  if (message.includes("ALERT_HR_01")) {
    return "Execution blocked. Ask your lead to verify the signed station practical and current shift ESD check-in. Your notes are still here.";
  }
  if (message.includes("permission denied for function record_phase7")) {
    return "Recording is unavailable. Ask your administrator to check production permissions.";
  }
  return message;
}

export function unitReceipt(mode: keyof typeof unitResults, values: {
  id: string; unitId: string; workOrderId: string; result: string; stepId?: string; testType: string; notes: string;
}) {
  const common = { id: values.id, work_order_id: values.workOrderId, production_unit_id: values.unitId };
  const note = values.notes.trim() || null;
  const fields: Record<string, string | null> = mode === "test"
    ? { ...common, result: values.result, test_type: values.testType.trim(), notes: note }
    : mode === "execution"
      ? { ...common, status: values.result, route_step_id: values.stepId ?? null, notes: note }
      : { ...common, result: values.result, route_step_id: values.stepId ?? null, findings: note };
  const table = { execution: "production_step_executions", inspection: "production_in_process_inspections",
    test: "production_unit_tests" }[mode];
  return { table, fields, id: values.id };
}

export function matchesUnitReceipt(receipt: ReturnType<typeof unitReceipt>, row: Record<string, unknown> | null) {
  return Boolean(row && Object.entries(receipt.fields).every(([field, expected]) => {
    const value = row[field];
    if ((field === "notes" || field === "findings") && typeof value === "string") {
      return (value.trim() || null) === expected;
    }
    return value === expected;
  }));
}
