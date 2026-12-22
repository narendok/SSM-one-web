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
