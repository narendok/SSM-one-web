import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { expect, it, vi } from "vitest";

it.each([true, false])("restores reviewed Sales values across selection changes (included=%s)", async included => {
  const messages = vi.fn();
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", error => errors.push(error.message));
  const dom = new JSDOM(readFileSync("public/auto-guided-requirement-wizard.html", "utf8"), {
    url: "https://example.test/auto-guided-requirement-wizard.html?bridge=demo&waitForSelections=1",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(w) {
      w.parent = { postMessage: messages };
      w.scrollTo = vi.fn();
      Object.defineProperty(w.HTMLElement.prototype, "innerText", {
        get() { return this.textContent; },
        set(value) { this.textContent = value; },
      });
    },
  });
  const w = dom.window;
  try {
    await new Promise(resolve => w.setTimeout(resolve, 10));
    w.sendGuidedDraftToSsm();
    expect(messages.mock.calls.some(([data]) => data.type === "SSM_GUIDED_REQUIREMENT_DRAFT")).toBe(false);
    expect(w.document.getElementById("guided-draft-status").textContent).toMatch(/Wait for saved selections/);
    w.dispatchEvent(new w.MessageEvent("message", {
      source: w.parent, origin: w.location.origin,
      data: { type: "SSM_GUIDED_RESTORE_SELECTIONS", bridgeId: "demo",
        rows: [{ id: "INT-0682", value: "Reviewed thermal test", included }] },
    }));
    expect(errors).toEqual([]);
    expect(messages).toHaveBeenCalledWith({ type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId: "demo" }, w.location.origin);
    expect(w.document.body.textContent.includes("Reviewed thermal test")).toBe(true);
    expect(w.document.querySelector('[aria-label*="Thermal Shock"][aria-label*="limits to confirm"]')).toBeTruthy();
    const checkbox = w.document.querySelector('input[aria-label^="Select INT-0682 "]');
    expect(checkbox.checked).toBe(included);
    expect(w.hasUnsentWizardChanges()).toBe(false);
    checkbox.click();
    expect(w.hasUnsentWizardChanges()).toBe(true);
    checkbox.click();
    expect(w.hasUnsentWizardChanges()).toBe(false);
    const status = w.document.getElementById("master-catalogue-status");
    const send = () => {
      w.sendGuidedDraftToSsm();
      return messages.mock.calls.at(-1)[0].wizardConfiguration.masterRequirements;
    };
    if (included) checkbox.click();
    expect(status.textContent).toMatch(/^0 selected parameters/);
    expect(send()).not.toHaveProperty("INT-0682");
    expect(messages.mock.calls.at(-1)[0].restoredSelectionIds).toEqual(included ? ["INT-0682"] : []);
    if (included) expect(messages.mock.calls.at(-1)[0].removedSelectionIds).toEqual(["INT-0682"]);
    checkbox.click();
    expect(status.textContent).toMatch(/^1 selected parameter /);
    expect(send()).toEqual({ "INT-0682": "Reviewed thermal test" });
    expect(errors).toEqual([]);
  } finally {
    w.close();
  }
}, 20000);

it("maps graphical choices after capture without accepting preset CAN", async () => {
  const dom = new JSDOM(readFileSync("public/auto-guided-requirement-wizard.html", "utf8"), {
    url: "https://example.test/auto-guided-requirement-wizard.html?bridge=sales",
    runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      w.parent = { postMessage: vi.fn() };
      w.scrollTo = vi.fn();
      Object.defineProperty(w.HTMLElement.prototype, "innerText", {
        get() { return this.textContent; },
        set(value) { this.textContent = value; },
      });
    },
  });
  const w = dom.window;
  try {
    await new Promise(resolve => w.setTimeout(resolve, 10));
    // Model the browser microtask checkpoint before an inline handler.
    w.queueMicrotask = callback => callback();
    const click = async id => {
      w.document.getElementById(id).click();
      await new Promise(resolve => w.setTimeout(resolve, 0));
    };
    const selected = id => w.document.querySelector('input[aria-label^="Select ' + id + ' "]')?.checked;
    const apply = w.document.getElementById("btn-send-guided-draft");
    expect(apply.parentElement).toBe(w.document.getElementById("btn-next").parentElement);
    expect(apply.disabled).toBe(true);
    await click("vcard-truck");
    await click("s1-ccard-india");
    await click("pwr-raw");
    for (const id of ["INT-0007", "INT-0427", "INT-0012", "INT-0046"]) expect(selected(id), id).toBe(true);
    expect(selected("INT-0460")).toBeFalsy();
    expect(apply.disabled).toBe(false);
    await click(apply.id);
    const drafts = w.parent.postMessage.mock.calls.filter(([msg]) => msg.type === "SSM_GUIDED_REQUIREMENT_DRAFT");
    expect(drafts).toHaveLength(1);
    const [[draft, origin]] = drafts;
    expect(origin).toBe(w.location.origin);
    expect(draft.bridgeId).toBe("sales");
    expect(Object.keys(draft.wizardConfiguration.masterRequirements).sort()).toEqual(["INT-0007", "INT-0012", "INT-0046", "INT-0427"]);
    expect(draft.wizardConfiguration.masterRequirements["INT-0012"]).toBe("India");
    await click("s1-ccard-india");
    expect(selected("INT-0012")).toBeFalsy();
    await click("s1-ccard-global");
    expect(selected("INT-0012")).toBe(true);
    await click("s1-ccard-global");
    expect(selected("INT-0012")).toBeFalsy();
    expect(selected("INT-0007")).toBe(true);
    const review = w.document.getElementById("guided-parameter-selection");
    review.scrollIntoView = vi.fn();
    await click("pill-7");
    expect(w.document.getElementById("btn-next").textContent).toBe("Review selected parameters");
    await click("btn-next");
    expect(w.document.activeElement).toBe(review);
    expect(review.scrollIntoView).toHaveBeenCalledOnce();
    await click("io_can_fd");
    expect(selected("INT-0460")).toBe(true);
  } finally { w.close(); }
}, 20000);

it("requires a decision before replacing a reviewed vehicle answer", async () => {
  const messages = vi.fn();
  const dom = new JSDOM(readFileSync("public/auto-guided-requirement-wizard.html", "utf8"), {
    url: "https://example.test/auto-guided-requirement-wizard.html?bridge=demo&waitForSelections=1",
    runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      w.parent = { postMessage: messages };
      w.scrollTo = vi.fn();
      Object.defineProperty(w.HTMLElement.prototype, "innerText", {
        get() { return this.textContent; },
        set(value) { this.textContent = value; },
      });
    },
  });
  const w = dom.window;
  try {
    const tick = () => new Promise(resolve => w.setTimeout(resolve, 5));
    await tick();
    w.dispatchEvent(new w.MessageEvent("message", {
      source: w.parent, origin: w.location.origin,
      data: { type: "SSM_GUIDED_RESTORE_SELECTIONS", bridgeId: "demo",
        rows: [{ id: "INT-0007", value: "Commercial truck", included: true }] },
    }));
    const apply = w.document.getElementById("btn-send-guided-draft");
    const chooseVehicle = async id => { w.document.getElementById(id).click(); await tick(); };
    await chooseVehicle("vcard-car");
    expect(apply.disabled).toBe(true);
    messages.mockClear();
    w.sendGuidedDraftToSsm();
    expect(messages).not.toHaveBeenCalled();
    const chooseAnswer = async mode => {
      const select = w.document.querySelector('[aria-label="Resolve INT-0007"]');
      select.value = mode;
      select.dispatchEvent(new w.Event("change", { bubbles: true }));
      await tick();
      expect(apply.disabled).toBe(false);
      apply.click();
      return messages.mock.calls.at(-1)[0].wizardConfiguration.masterRequirements["INT-0007"];
    };
    expect(await chooseAnswer("prior")).toBe("Commercial truck");
    expect(await chooseAnswer("new")).toBe("Passenger car");
    await chooseVehicle("vcard-tractor");
    expect(apply.disabled).toBe(true);
    await chooseVehicle("vcard-truck");
    expect(apply.disabled).toBe(false);
    apply.click();
    expect(messages.mock.calls.at(-1)[0].wizardConfiguration.masterRequirements["INT-0007"]).toBe("Commercial truck");
  } finally { w.close(); }
}, 20000);
