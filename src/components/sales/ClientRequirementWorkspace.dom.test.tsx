/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ExternalPortalWorkspace } from "@/routes/external-portal.$token";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "client" } }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("@/lib/external-portal.functions", () => ({
  acceptExternalInvitation: vi.fn(), getExternalPortal: vi.fn(), respondToExternalReview: vi.fn(),
}));
vi.mock("@/lib/client-requirement-intake.functions", () => ({ submitClientRequirement: vi.fn() }));
vi.mock("./ClientBaselineReviews", () => ({ ClientBaselineReviews: () => null }));

it("restores client selections within a scope and clears them on reassignment", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  function load(customer: string, revision = 3) {
    client.setQueryData(["external-portal", "client"], {
      intakePolicy: revision ? { revision, groups: revision === 3 ? [2, 6] : [1, 7] } : null,
      name: customer, party: customer, rooms: [], reviews: [], shares: [], transmittals: [], uploadRequests: [],
      protectedIntakeAvailability: { reason: "" },
      requirementAccess: { state: "ACTIVE", accessScope: { customerIds: [customer], opportunityIds: ["opp"] } },
    });
  }
  load("First");
  render(<QueryClientProvider client={client}><ExternalPortalWorkspace /></QueryClientProvider>);
  function open(ready = true) {
    fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
    const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
    if (ready) confirmRestore(frame);
    return frame;
  }
  function confirmRestore(frame: HTMLIFrameElement) {
    fireEvent(window, new MessageEvent("message", {
      origin: window.location.origin, source: frame.contentWindow,
      data: { type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId: new URL(frame.src).searchParams.get("bridge") },
    }));
  }
  function apply(frame: HTMLIFrameElement, region: string) {
    fireEvent(window, new MessageEvent("message", {
      origin: window.location.origin, source: frame.contentWindow,
      data: {
        type: "SSM_GUIDED_REQUIREMENT_DRAFT", bridgeId: new URL(frame.src).searchParams.get("bridge"),
        wizardConfiguration: { masterRequirements: { "INT-0012": region } },
      },
    }));
  }
  const initial = open(false);
  expect(new URL(initial.src).searchParams.get("waitForSelections")).toBe("1");
  apply(initial, "Premature");
  expect((screen.getByPlaceholderText("Requirement detail") as HTMLTextAreaElement).value).toBe("");
  confirmRestore(initial);
  expect(new URL(initial.src).searchParams.get("intakeGroups")).toBe("2,6");
  apply(initial, "North");
  load("First", 4);
  await screen.findByText(/This draft keeps its original groups/);
  const detail = screen.getByPlaceholderText("Requirement detail") as HTMLTextAreaElement;
  expect(detail.value).toContain("North");
  const frame = open(false);
  expect(new URL(frame.src).searchParams.get("intakeGroups")).toBe("2,6");
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fireEvent.load(frame);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({
    rows: [{ id: "INT-0012", value: "North", included: true }],
  }), window.location.origin);
  confirmRestore(frame);
  apply(frame, "South");
  expect(detail.value).toContain("South");
  expect(screen.getByText("What is the target country/market?")).toBeTruthy();
  const remove = (frame: HTMLIFrameElement, id: string | string[]) => {
    fireEvent(window, new MessageEvent("message", {
      origin: window.location.origin, source: frame.contentWindow,
      data: { type: "SSM_GUIDED_REQUIREMENT_DRAFT", bridgeId: new URL(frame.src).searchParams.get("bridge"),
        removedSelectionIds: Array.isArray(id) ? id : [id], wizardConfiguration: { masterRequirements: {} } },
    }));
  };
  const clearFrame = open();
  remove(clearFrame, "INT-0047");
  expect(screen.getByText(/The selection changed/)).toBeTruthy();
  expect(detail.value).toContain("INT-0012: South");
  fireEvent.change(detail, { target: { value: "Manual context\n" + detail.value } });
  remove(clearFrame, "INT-0012");
  expect(detail.value).toContain("Manual context");
  expect(detail.value).not.toContain("INT-0012");
  expect(screen.queryByText(/Selected wizard parameters/)).toBeNull();
  expect(screen.getByText("Submit client requirement").hasAttribute("disabled")).toBe(true);
  fireEvent.change(detail, { target: { value: "" } });
  apply(open(), "South");
  fireEvent.change(detail, { target: { value: "Manual context\n" + detail.value } });
  apply(open(), "West");
  expect(detail.value).toContain("Manual context");
  expect(detail.value).not.toContain("INT-0012: South");
  expect(screen.getByText("West")).toBeTruthy();
  fireEvent.change(detail, { target: { value: "Manual notes" } });
  apply(open(), "East");
  expect(detail.value).toBe("Manual notes");
  load("First", 0);
  await screen.findByText("Retry intake settings");
  expect(screen.getByRole("button", { name: "Guided Requirement Wizard" }).hasAttribute("disabled")).toBe(true);
  expect(detail.value).toBe("Manual notes");
  load("First", 4);
  await screen.findByText(/This draft keeps its original groups/);
  const confirm=vi.spyOn(window,"confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Start new draft" }));
  expect(detail.value).toBe("Manual notes");
  fireEvent.click(screen.getByRole("button", { name: "Start new draft" }));
  confirm.mockRestore();
  const fresh = open();
  expect(new URL(fresh.src).searchParams.get("intakeGroups")).toBe("1,7");
  const ids = ["INT-0012", "INT-0047", "INT-0061", "INT-0682", "INT-0005"];
  const answers = Object.fromEntries(ids.map(id => [id, id + " " + "x".repeat(1900)]));
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: fresh.contentWindow,
    data: { type: "SSM_GUIDED_REQUIREMENT_DRAFT", bridgeId: new URL(fresh.src).searchParams.get("bridge"),
      wizardConfiguration: { masterRequirements: answers } },
  }));
  expect(detail.value).not.toContain("Selected Master Parameters");
  for (const id of ids) expect(screen.getByText(answers[id])).toBeTruthy();
  remove(open(), ids);
  expect(screen.queryByText(/Selected wizard parameters/)).toBeNull();
  apply(open(), "Restored");
  expect(screen.getByText("Restored")).toBeTruthy();
  load("Second");
  await screen.findByRole("heading", { name: "Second" });
  expect(screen.getByPlaceholderText("Requirement detail")).toHaveProperty("value", "");
  expect(screen.queryByText("INT-0012")).toBeNull();
});
