import { describe, expect, it } from "vitest";
import { selectLifecycleSettingsDepartment, isLifecycleTemplateActionAvailable, lifecycleTemplateMutationStatus } from "./lifecycle-template-settings";

describe("lifecycle template settings safety", () => {
  it("does not expose template management until protected action acceptance is complete", () => {
    expect(isLifecycleTemplateActionAvailable()).toBe(false);
  });

  it("labels protected controls as acceptance-pending rather than working actions", () => {
    expect(lifecycleTemplateMutationStatus()).toEqual({
      available: false,
      message: "Protected draft content, cloning, activation, retirement, and stage actions are acceptance-pending and cannot change records from this register.",
    });
  });
});
describe("lifecycle settings department selection", () => {
  const departments = [{ id: "hardware" }, { id: "quality" }];
  it("keeps an available explicit selection ahead of the workspace department", () => {
    expect(selectLifecycleSettingsDepartment(departments, "quality", "hardware")).toBe("quality");
  });
  it("skips stale selections and queries only an available department", () => {
    expect(selectLifecycleSettingsDepartment(departments, "retired", "quality")).toBe("quality");
    expect(selectLifecycleSettingsDepartment(departments, "retired", "removed")).toBe("hardware");
    expect(selectLifecycleSettingsDepartment([], "retired", "removed")).toBe("");
  });
});