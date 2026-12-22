/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExternalPortalWorkspace } from "@/routes/external-portal.$token";

const submit = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "client" } }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/external-portal.functions", () => ({
  acceptExternalInvitation: vi.fn(), getExternalPortal: vi.fn(), respondToExternalReview: vi.fn(),
}));
vi.mock("@/lib/client-requirement-intake.functions", () => ({ submitClientRequirement: submit }));
vi.mock("@/lib/client-requirement-intake", async importOriginal => ({
  ...await importOriginal<object>(), protectedIntakeAvailability: { available: true },
}));
vi.mock("./ClientBaselineReviews", () => ({ ClientBaselineReviews: () => null }));
afterEach(() => { cleanup(); submit.mockReset(); });

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["external-portal", "client"], {
    intakePolicy: { revision: 2, groups: [1, 7] },
    name: "Client", party: "Client", rooms: [], reviews: [], shares: [], transmittals: [], uploadRequests: [],
    protectedIntakeAvailability: { reason: "" },
    requirementAccess: { state: "ACTIVE", accessScope: { customerIds: [crypto.randomUUID()], opportunityIds: [crypto.randomUUID()] } },
  });
  render(<QueryClientProvider client={client}><ExternalPortalWorkspace /></QueryClientProvider>);
  fireEvent.change(screen.getByPlaceholderText("Requirement title"), { target: { value: "Pilot" } });
  const detail = screen.getByPlaceholderText("Requirement detail") as HTMLTextAreaElement;
  fireEvent.change(detail, { target: { value: "24 V controller" } });
  return detail;
}

it("locks the form and retries only the original scoped request after a lost reply", async () => {
  const detail = open();
  let reject!: (error: Error) => void;
  submit.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const send = screen.getByText("Submit client requirement");
  fireEvent.click(send);
  fireEvent.click(send);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(detail.disabled).toBe(true);
  expect(screen.getByText("Start new draft").hasAttribute("disabled")).toBe(true);
  reject(new Error("offline"));
  const retry = await screen.findByText("Retry original submission");
  expect(detail.value).toBe("24 V controller");
  const requirementId = crypto.randomUUID();
  submit.mockResolvedValueOnce({ requirementId });
  fireEvent.click(retry);
  expect(await screen.findByText("Submitted requirement " + requirementId)).toBeTruthy();
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(detail.value).toBe("");
  expect(detail.disabled).toBe(false);
});

it("preserves the draft when the server does not confirm a requirement ID", async () => {
  const detail = open();
  submit.mockResolvedValueOnce({ requirementId: "invalid" });
  fireEvent.click(screen.getByText("Submit client requirement"));
  expect(await screen.findByText(/Unconfirmed request/)).toBeTruthy();
  expect(detail.value).toBe("24 V controller");
  expect(screen.getByText("Guided Requirement Wizard").hasAttribute("disabled")).toBe(true);
});
