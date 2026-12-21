import { describe, expect, it } from "vitest";
import {
  guidedConfigurationToDraft,
  guidedStateToMasterSpecFields,
  normalizeGuidedMasterSelections,
  reviewedSummary,
  readEnquiryGuidedParameters,
} from "./guided-requirement-bridge";
import { masterSpecificationDraftSchema } from "./master-specification";

describe("guided-requirement-bridge", () => {
  it("maps 7-step wizard fields into a valid MasterSpecificationDraft payload", () => {
    const fields = guidedStateToMasterSpecFields({
      vehicle: "Commercial Truck",
      installLoc: "Under-dash Cabin",
      mountScheme: "DIN bracket",
      voltageSystem: "24V",
      powerQuality: "raw",
      batteryType: "Li-Ion 1000mAh",
      has4G: true,
      has2G: true,
      simType: "eSIM",
      gnssOption: "GPS + NavIC",
      targetCountries: ["India (AIS-140)"],
      hasCAN: true,
      hasRS485: true,
      connectorOption: "20-Pin Sealed",
      custConnectorPN: "TE-12345",
      pins: [
        { type: "DI", label: "Ignition", purpose: "Key sense", spec: "24V" },
        { type: "DO", label: "Relay", purpose: "Immobilizer", spec: "1A" },
        { type: "AI", label: "Fuel", purpose: "Level", spec: "0-5V" },
        { type: "CAN", label: "CAN1", purpose: "J1939", spec: "250kbps" },
      ],
      ipRating: "IP67",
      dimL: 110,
      dimW: 75,
      dimH: 28,
      enclosurePreset: "Aluminum",
      tempRange: "-20C to +70C",
      saltSpray: "96h",
      protoBatch: "25 units",
      pilotBatch: "200 units",
      sopAnnual: "10000 units",
      masterRequirements: {
        "INT-0012": "India (AIS-140)",
        BAD_ID: "ignored",
      },
      customRequirements: [{ label: "OTA", text: "Signed firmware update" }],
    });

    expect(fields.powerAndUnits).toContain("24V");
    expect(fields.powerAndUnits).toContain("Li-Ion 1000mAh");
    expect(fields.interfaces).toContain("1 digital input(s)");
    expect(fields.interfaces).toContain("TE-12345");
    expect(fields.connectivityAndGnss).toContain("4G/LTE");
    expect(fields.connectivityAndGnss).toContain("NavIC");
    expect(fields.environmentAndIp).toContain("IP67");
    expect(fields.environmentAndIp).toContain("110 × 75 × 28 mm");
    expect(fields.volumes).toContain("10000 units");
    expect(fields.workstreams).toEqual(expect.arrayContaining(["HARDWARE", "FIRMWARE", "MECHANICAL", "TEST", "MANUFACTURING"]));
    expect(fields.requirementSummary).toContain("INT-0012: India (AIS-140)");
    expect(fields.requirementSummary).not.toContain("BAD_ID");
    expect(fields.requirementSummary).toContain("Signed firmware update");

    const parsed = masterSpecificationDraftSchema.safeParse({
      proposedName: "AIS-140 Fleet Gateway",
      customerOrInternalOwner: "Demo OEM",
      industryApplication: fields.industryApplication,
      productFamily: "Telematics",
      developmentScope: fields.developmentScope,
      workstreams: fields.workstreams,
      requirementSummary: fields.requirementSummary,
      powerAndUnits: fields.powerAndUnits,
      interfaces: fields.interfaces,
      connectivityAndGnss: fields.connectivityAndGnss,
      environmentAndIp: fields.environmentAndIp,
      volumes: fields.volumes,
      schedule: fields.schedule,
      requestedStandards: fields.requestedStandards,
      exclusions: "To be confirmed",
    });
    expect(parsed.success).toBe(true);
  });

  it("filters master selections to known INT-XXXX identifiers", () => {
    const known = new Set(["INT-0001", "INT-0012"]);
    expect(
      normalizeGuidedMasterSelections(
        { "INT-0001": " Acme ", "INT-0012": "India", "INT-9999": "skip", invalid: "skip" },
        known,
      ),
    ).toEqual([
      ["INT-0001", "Acme"],
      ["INT-0012", "India"],
    ]);
  });

  it("recovers complete enquiry parameter blocks and rejects ambiguous or truncated blocks", () => {
    const header = "Selected Master Parameters (2):";
    const complete = [header, "INT-0012: India", "INT-0047: 24 V"].join("\n");
    expect(readEnquiryGuidedParameters("Pilot enquiry\n\n" + complete + "\n\nAdditional Guided Details:\n- Context")).toEqual([
      { id: "INT-0012", value: "India" },
      { id: "INT-0047", value: "24 V" },
    ]);
    expect(readEnquiryGuidedParameters(header + "\nINT-0012: India")).toEqual([]);
    expect(readEnquiryGuidedParameters(complete.replace("INT-0047", "INT-0012"))).toEqual([]);
    expect(readEnquiryGuidedParameters(complete + "\n\n" + complete)).toEqual([]);
  });

  it("handles masterRequirementsOnly mode cleanly", () => {
    const draft = guidedConfigurationToDraft({
      voltageSystem: "24V",
      masterRequirementsOnly: true,
      masterRequirements: { "INT-0012": "EU (E-Mark)" },
    });
    expect(draft.parameterValues).toEqual({ "INT-0012": "EU (E-Mark)" });
    expect(draft.unassignedSuggestions).toEqual([]);
  });
});

it("keeps manual context while removing only the unmodified duplicate parameter block", () => {
  const block = "Selected Master Parameters (1):\nINT-0047: 12 V";
  expect(reviewedSummary("Pilot\n" + block + "\nManual note", block, true, 1)).toBe("Pilot\n\nManual note");
  expect(() => reviewedSummary(block, block, true, 0)).toThrow("requirement summary");
  expect(reviewedSummary(block, block, false, 0)).toBe(block);
  expect(() => reviewedSummary(block.replace("12", "48"), block, true, 1)).toThrow("edited parameter list");
});
