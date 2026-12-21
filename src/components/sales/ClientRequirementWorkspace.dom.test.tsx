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
  function load(customer: string) {
    client.setQueryData(["external-portal", "client"], {
      name: customer, party: customer, rooms: [], reviews: [], shares: [], transmittals: [], uploadRequests: [],
      protectedIntakeAvailability: { reason: "" },
      requirementAccess: { state: "ACTIVE", accessScope: { customerIds: [customer], opportunityIds: ["opp"] } },
    });
  }
  load("First");
  render(<QueryClientProvider client={client}><ExternalPortalWorkspace /></QueryClientProvider>);
  function open() {
    fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
    return screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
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
  apply(open(), "North");
  const detail = screen.getByPlaceholderText("Requirement detail") as HTMLTextAreaElement;
  expect(detail.value).toContain("North");
  const frame = open();
  const post = vi.spyOn(frame.contentWindow!, "postMessage");
  fireEvent.load(frame);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({
    rows: [{ id: "INT-0012", value: "North", included: true }],
  }), window.location.origin);
  apply(frame, "South");
  expect(detail.value).toContain("South");
  expect(screen.getByText("What is the target country/market?")).toBeTruthy();
  fireEvent.change(detail, { target: { value: "Manual context\n" + detail.value } });
  apply(open(), "West");
  expect(detail.value).toContain("Manual context");
  expect(detail.value).not.toContain("INT-0012: South");
  expect(screen.getByText("West")).toBeTruthy();
  fireEvent.change(detail, { target: { value: "Manual notes" } });
  apply(open(), "East");
  expect(detail.value).toBe("Manual notes");
  load("Second");
  await screen.findByRole("heading", { name: "Second" });
  expect(screen.getByPlaceholderText("Requirement detail")).toHaveProperty("value", "");
  expect(screen.queryByText("INT-0012")).toBeNull();
});
