import type { MasterSpecificationDraft } from "@/lib/master-specification";

export type EngineeringWorkstream = MasterSpecificationDraft["workstreams"][number];

export interface GuidedRequirementSuggestion {
  id: string;
  label: string;
  value: string;
  line: number;
}

export interface GuidedRequirementDraft {
  projectTitle: string;
  scopeSummary: string;
  parameterValues: Record<string, string>;
  parameterSources: Record<string, { label: string; line: number; sourceType: "wizard" }>;
  unassignedSuggestions: GuidedRequirementSuggestion[];
  rawSnippet: string;
}

export interface GuidedMasterSpecFields {
  projectTitle: string;
  industryApplication: string;
  developmentScope: string;
  requirementSummary: string;
  summaryWithoutRows?: string;
  workstreams: EngineeringWorkstream[];
  powerAndUnits: string;
  interfaces: string;
  connectivityAndGnss: string;
  environmentAndIp: string;
  volumes: string;
  schedule: string;
  requestedStandards: string;
  exclusions: string;
  mappedFieldCount: number;
  selectedParameters: Array<{ id: string; value: string }>;
}

const AUTO_MAPPED_KEYS = new Set([
  "voltageSystem",
  "has4G",
  "has2G",
  "targetCountries",
  "targetCountry",
  "simType",
  "gnssOption",
  "hasCAN",
  "pins",
  "hasRS485",
  "hasRS232",
  "ipRating",
  "dimL",
  "dimW",
  "dimH",
  "batteryType",
  "tempRange",
  "protoBatch",
  "pilotBatch",
  "sopAnnual",
  "vehicle",
  "installLoc",
  "mountScheme",
  "powerQuality",
  "enclosurePreset",
  "connectorOption",
  "custConnectorPN",
  "saltSpray",
  "customRequirements",
  "masterRequirements",
  "masterRequirementsOnly",
]);

function displayValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function clamp(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function flattenSuggestions(value: unknown, path: string, result: Array<{ label: string; value: string }>): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      if (item && typeof item === "object") {
        const row = item as Record<string, unknown>;
        const meaningful = [row["type"], row["label"], row["purpose"], row["spec"], row["text"]]
          .map(displayValue)
          .filter(Boolean);
        if (meaningful.length) result.push({ label: `${path} ${index + 1}`, value: meaningful.join(" · ") });
        else flattenSuggestions(item, `${path} ${index + 1}`, result);
      } else {
        const text = displayValue(item);
        if (text) result.push({ label: `${path} ${index + 1}`, value: text });
      }
    });
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flattenSuggestions(child, `${path} · ${key.replace(/([A-Z])/g, " $1")}`, result);
    }
    return;
  }
  const text = displayValue(value);
  if (text) result.push({ label: path, value: text });
}

/** Keep only valid INT-XXXX master-catalogue selections while preserving blank values for review. */
export function normalizeGuidedMasterSelections(
  selected: unknown,
  knownIds: ReadonlySet<string>,
): Array<readonly [string, string]> {
  if (!selected || typeof selected !== "object" || Array.isArray(selected)) return [];
  return Object.entries(selected as Record<string, unknown>).flatMap(([id, value]) =>
    /^INT-\d{4}$/.test(id) && knownIds.has(id) && typeof value === "string"
      ? [[id, value.trim().slice(0, 2000)] as const]
      : [],
  );
}

/** Recover draft suggestions from the legacy enquiry summary when the whole block is present. */
export function invalidGuidedSelection(summary: string) {
  const headers = summary.match(/^[ \t]*Selected Master Parameters[ \t]*\(/gim);
  return !!headers && (headers.length !== 1 || !readEnquiryGuidedParameters(summary).length);
}

export function readEnquiryGuidedParameters(summary: string): GuidedMasterSpecFields["selectedParameters"] {
  const sections = [...summary.matchAll(/^Selected Master Parameters \((\d+)\):\r?\n([\s\S]*?)(?=\r?\n\r?\nAdditional Guided Details:|(?![\s\S]))/gm)];
  if (sections.length !== 1) return [];

  const [, count, block] = sections[0];
  const rows = block.trimEnd().split(/\r?\n/).map((line) => /^((?:INT-)\d{4}): (\S.*)$/.exec(line));
  if (rows.length !== Number(count) || rows.length > 1000 || rows.some((row) => !row || row[2].length > 2000)) return [];

  const parameters = rows.flatMap((row) => row ? [{ id: row[1], value: row[2] }] : []);
  return new Set(parameters.map(({ id }) => id)).size === parameters.length ? parameters : [];
}

/** Turn the guided HTML wizard state into normalized draft fields plus reviewable suggestions. */
export function guidedConfigurationToDraft(state: Record<string, unknown>): GuidedRequirementDraft {
  const text = (value: unknown) => displayValue(value);
  const enabled = (key: string) => state[key] === true;
  const pins = Array.isArray(state["pins"])
    ? state["pins"].filter((pin): pin is Record<string, unknown> => Boolean(pin) && typeof pin === "object")
    : [];
  const countPins = (type: string) => pins.filter((pin) => pin["type"] === type).length;
  const pinSummary = (type: string) =>
    pins
      .filter((pin) => pin["type"] === type)
      .map((pin) => [pin["label"], pin["purpose"], pin["spec"]].map(text).filter(Boolean).join(" — "))
      .filter(Boolean)
      .join("; ");

  const values: Record<string, string> = {
    system_voltage: text(state["voltageSystem"]),
    cellular: [enabled("has4G") ? "4G/LTE" : "", enabled("has2G") ? "2G fallback" : ""].filter(Boolean).join("; "),
    region: Array.isArray(state["targetCountries"])
      ? state["targetCountries"].map(text).filter(Boolean).join(", ")
      : text(state["targetCountry"]),
    sim: text(state["simType"]),
    gnss: text(state["gnssOption"]),
    can: enabled("hasCAN")
      ? `${Math.max(1, countPins("CAN"))} CAN interface requested; confirm protocol, speed and topology.`
      : "",
    digital_inputs: countPins("DI") ? `${countPins("DI")} digital input(s)${pinSummary("DI") ? `: ${pinSummary("DI")}` : ""}` : "",
    digital_outputs: countPins("DO") ? `${countPins("DO")} digital output(s)${pinSummary("DO") ? `: ${pinSummary("DO")}` : ""}` : "",
    analog_inputs: countPins("AI") ? `${countPins("AI")} analog input(s)${pinSummary("AI") ? `: ${pinSummary("AI")}` : ""}` : "",
    serial_ports: [enabled("hasRS485") ? "RS485" : "", enabled("hasRS232") ? "RS232" : ""].filter(Boolean).join(", "),
    connector: [text(state["connectorOption"]), text(state["custConnectorPN"]) ? `Customer PN: ${text(state["custConnectorPN"])}` : ""]
      .filter(Boolean)
      .join(" · "),
    ip: text(state["ipRating"]),
    dimensions: [state["dimL"], state["dimW"], state["dimH"]].map(text).every(Boolean)
      ? `${text(state["dimL"])} × ${text(state["dimW"])} × ${text(state["dimH"])} mm`
      : "",
    enclosure: text(state["enclosurePreset"]),
    battery: text(state["batteryType"]),
    temperature: text(state["tempRange"])
      ? `Wizard preset: ${text(state["tempRange"])}. Confirm numeric min/max with customer.`
      : "",
    salt_spray: text(state["saltSpray"]),
    quantity: [
      text(state["protoBatch"]) ? `Prototype: ${text(state["protoBatch"])}` : "",
      text(state["pilotBatch"]) ? `Pilot: ${text(state["pilotBatch"])}` : "",
      text(state["sopAnnual"]) ? `Annual SOP: ${text(state["sopAnnual"])}` : "",
    ]
      .filter(Boolean)
      .join("; "),
    use_case: [
      text(state["vehicle"]) ? `Vehicle: ${text(state["vehicle"])}` : "",
      text(state["installLoc"]) ? `Installation: ${text(state["installLoc"])}` : "",
      text(state["mountScheme"]) ? `Mounting: ${text(state["mountScheme"])}` : "",
      text(state["powerQuality"]) ? `Power profile: ${text(state["powerQuality"])}` : "",
    ]
      .filter(Boolean)
      .join("; "),
  };

  const master = state["masterRequirements"];
  const masterOnly = state["masterRequirementsOnly"] === true;
  if (masterOnly) {
    for (const id of Object.keys(values)) delete values[id];
  }
  if (master && typeof master === "object" && !Array.isArray(master)) {
    for (const [id, value] of Object.entries(master)) {
      if (/^INT-\d{4}$/.test(id) && typeof value === "string" && value.trim()) {
        values[id] = value.trim().slice(0, 2000);
      }
    }
  }

  const parameterValues = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
  const parameterSources = Object.fromEntries(
    Object.keys(parameterValues).map((key, index) => [
      key,
      {
        label: `Guided requirements · ${key.replace(/_/g, " ")}`,
        line: index + 1,
        sourceType: "wizard" as const,
      },
    ]),
  );

  const extra: Array<{ label: string; value: string }> = [];
  for (const [key, value] of Object.entries(state)) {
    if (masterOnly) break;
    if (AUTO_MAPPED_KEYS.has(key)) {
      if (key === "pins" || key === "customRequirements") {
        flattenSuggestions(value, key === "pins" ? "Pin detail" : "Custom requirement", extra);
      }
      continue;
    }
    flattenSuggestions(value, key.replace(/([A-Z])/g, " $1"), extra);
  }

  const unassignedSuggestions = extra.map((item, index) => ({
    id: `wizard-${index + 1}`,
    label: item.label,
    value: item.value,
    line: index + 1,
  }));

  const rawSnippet = JSON.stringify({
    source: "Auto-guided requirements wizard",
    status: "Draft suggestions; customer confirmation required",
    wizardConfiguration: state,
  }).slice(0, 30000);

  return {
    projectTitle: `${text(state["vehicle"]) || "Device"} requirements · Draft`,
    scopeSummary:
      "Auto-guided 7-step requirement draft. Review every value with the customer; wizard defaults are not approved requirements.",
    parameterValues,
    parameterSources,
    unassignedSuggestions,
    rawSnippet,
  };
}

/** Map the 7-step guided wizard state directly into SSMone OpportunityDialog / Master Specification fields. */
export function guidedStateToMasterSpecFields(state: Record<string, unknown>): GuidedMasterSpecFields {
  const draft = guidedConfigurationToDraft(state);
  const p = draft.parameterValues;

  const powerAndUnits = clamp(
    [p["system_voltage"] ? `Voltage: ${p["system_voltage"]}` : "", p["battery"] ? `Battery: ${p["battery"]}` : "", displayValue(state["powerQuality"]) ? `Power quality: ${displayValue(state["powerQuality"])}` : ""]
      .filter(Boolean)
      .join(" | "),
    1000,
  );

  const interfaces = clamp(
    [
      p["digital_inputs"],
      p["digital_outputs"],
      p["analog_inputs"],
      p["can"],
      p["serial_ports"] ? `Serial: ${p["serial_ports"]}` : "",
      p["connector"] ? `Harness/Connector: ${p["connector"]}` : "",
    ]
      .filter(Boolean)
      .join(" | "),
    1000,
  );

  const connectivityAndGnss = clamp(
    [
      p["cellular"] ? `Cellular: ${p["cellular"]}` : "",
      p["sim"] ? `SIM: ${p["sim"]}` : "",
      p["gnss"] ? `GNSS: ${p["gnss"]}` : "",
      p["region"] ? `Target region: ${p["region"]}` : "",
    ]
      .filter(Boolean)
      .join(" | "),
    1000,
  );

  const environmentAndIp = clamp(
    [
      p["ip"] ? `IP Rating: ${p["ip"]}` : "",
      p["dimensions"] ? `Dimensions: ${p["dimensions"]}` : "",
      p["enclosure"] ? `Enclosure: ${p["enclosure"]}` : "",
      p["temperature"],
      p["salt_spray"] ? `Salt spray: ${p["salt_spray"]}` : "",
    ]
      .filter(Boolean)
      .join(" | "),
    1000,
  );

  const volumes = clamp(p["quantity"] ?? "", 1000);
  const schedule = clamp(
    displayValue(state["targetTimeline"]) ||
      (volumes ? "Confirm Proto / Pilot / SOP target dates with customer." : ""),
    1000,
  );

  const standards: string[] = [];
  if (p["region"]) standards.push(`Target market compliance: ${p["region"]}`);
  if (p["salt_spray"]) standards.push(`Salt spray: ${p["salt_spray"]}`);
  if (p["ip"]) standards.push(`Ingress target: ${p["ip"]}`);
  const requestedStandards = clamp(standards.join(" | "), 2000);

  const industryApplication = clamp(
    [displayValue(state["vehicle"]), displayValue(state["installLoc"])].filter(Boolean).join(" · "),
    240,
  );

  const workstreamSet = new Set<EngineeringWorkstream>(["HARDWARE"]);
  if (p["cellular"] || p["gnss"] || p["can"] || p["serial_ports"] || p["digital_inputs"] || p["digital_outputs"]) {
    workstreamSet.add("FIRMWARE");
  }
  if (p["ip"] || p["dimensions"] || p["enclosure"] || p["connector"] || displayValue(state["mountScheme"])) {
    workstreamSet.add("MECHANICAL");
  }
  if (p["temperature"] || p["salt_spray"] || requestedStandards) {
    workstreamSet.add("TEST");
  }
  if (p["quantity"]) {
    workstreamSet.add("MANUFACTURING");
  }

  const masterEntries = Object.entries(p)
    .filter(([key]) => /^INT-\d{4}$/.test(key))
    .map(([id, value]) => ({ id, value }));

  const extraEntries = draft.unassignedSuggestions
    .slice(0, 25)
    .map((item) => `- ${item.label}: ${item.value}`);

  const summarySections = [
    draft.scopeSummary,
    p["use_case"] ? `Context: ${p["use_case"]}` : "",
    masterEntries.length ? `Selected Master Parameters (${masterEntries.length}):\n${masterEntries.map(({ id, value }) => `${id}: ${value}`).join("\n")}` : "",
    extraEntries.length ? `Additional Guided Details:\n${extraEntries.join("\n")}` : "",
  ].filter(Boolean);

  const requirementSummary = clamp(summarySections.join("\n\n"), 8000);
  const developmentScope = clamp(
    [
      p["use_case"] || "Guided 7-step product requirement intake",
      p["connector"] ? `Harness: ${p["connector"]}` : "",
    ]
      .filter(Boolean)
      .join(" | "),
    2000,
  );

  return {
    projectTitle: draft.projectTitle,
    industryApplication,
    developmentScope,
    requirementSummary,
    summaryWithoutRows: summarySections.filter(section => !section.startsWith("Selected Master Parameters (")).join("\n\n"),
    workstreams: Array.from(workstreamSet),
    powerAndUnits,
    interfaces,
    connectivityAndGnss,
    environmentAndIp,
    volumes,
    schedule,
    requestedStandards,
    exclusions: "",
    mappedFieldCount: Object.keys(p).length,
    selectedParameters: masterEntries,
  };
}

/** Only remove a generated list if it still matches its original source exactly. */
export function reviewedSummary(summary: string, original: string, hasSelectionList: boolean, retainedRows: number, allowEmptyDraft = false) {
  if (!hasSelectionList || !/^Selected Master Parameters/m.test(summary)) return summary;
  const block = /^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m;
  const normalized = summary.replaceAll("\r\n", "\n");
  const source = original.replaceAll("\r\n", "\n");
  const generated = source.match(block)?.[0];
  if (!generated || !readEnquiryGuidedParameters(source).length ||
      normalized.match(block)?.[0] !== generated ||
      (normalized.match(/^Selected Master Parameters/gm) ?? []).length !== 1) {
    throw new Error("Review the edited parameter list in the summary. Keep manual notes and move selected values into the parameter rows.");
  }
  const remaining = normalized.replace(block, "").trim();
  if (!remaining && !retainedRows) {
    if (allowEmptyDraft) return "";
    throw new Error("Enter a requirement summary or keep at least one parameter.");
  }
  return remaining || "See reviewed parameter rows.";
}

/** Restrict edits to the parsed block so matching IDs in notes stay intact. */
export function replaceEnquiryAnswer(summary: string, id: string, value: string) {
  return summary.replace(/^Selected Master Parameters \(\d+\):(?:\r?\nINT-\d{4}: .+)+/m,
    block => block.replace(/^INT-\d{4}: .+$/gm, line =>
      line.startsWith(id + ": ") ? id + ": " + value : line));
}
