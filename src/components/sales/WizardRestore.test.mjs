import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { expect, it, vi } from "vitest";

it("restores reviewed Sales answers offline using the wizard's project-specific limits", async () => {
  const messages = vi.fn();
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", error => errors.push(error.message));
  const dom = new JSDOM(readFileSync("public/auto-guided-requirement-wizard.html", "utf8"), {
    url: "https://example.test/auto-guided-requirement-wizard.html?bridge=demo",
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
    w.dispatchEvent(new w.MessageEvent("message", {
      source: w.parent, origin: w.location.origin,
      data: { type: "SSM_GUIDED_RESTORE_SELECTIONS", bridgeId: "demo",
        rows: [{ id: "INT-0682", value: "Reviewed thermal test", included: true }] },
    }));
    expect(errors).toEqual([]);
    expect(messages).toHaveBeenCalledWith({ type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId: "demo" }, w.location.origin);
    expect(w.document.body.textContent).toContain("Reviewed thermal test");
    expect(w.document.querySelector('[aria-label*="Thermal Shock"][aria-label*="limits to confirm"]')).toBeTruthy();
  } finally {
    w.close();
  }
}, 20000);
