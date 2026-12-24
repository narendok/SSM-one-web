/** @vitest-environment jsdom */

import { GuidedRequirementWizardDialog } from "./GuidedRequirementWizardDialog";
import { act } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EnquiryDialog, OpportunityDialog } from "./SalesIntakeDialogs";

const verify = vi.hoisted(() => vi.fn());
vi.mock("@/lib/verify-saved-proposal", () => ({ verifySavedProposal: verify }));
const reviseDraft = vi.fn();
const linkCustomer = vi.fn();
const createEnquiry = vi.fn();
const createOpportunity = vi.fn();
const saveSpecification = vi.fn();
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

vi.mock("@/lib/sales.functions", () => ({ reviseDraftEnquiry: "reviseDraftEnquiry", linkEnquiryCustomer:"linkCustomer", createCustomer: "createCustomer", createSalesEnquiry: "createSalesEnquiry", createSalesOpportunity: "createSalesOpportunity" }));
vi.mock("@/lib/master-specifications.functions", () => ({ saveMasterSpecification: "saveMasterSpecification" }));
vi.mock("@tanstack/react-start", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-start")>("@tanstack/react-start");
  return { ...actual, useServerFn: (operation: string) => operation === "reviseDraftEnquiry" ? reviseDraft : operation === "linkCustomer" ? linkCustomer : operation === "createSalesEnquiry" ? createEnquiry : operation === "createSalesOpportunity" ? createOpportunity : saveSpecification };
});

const customer = { id: "customer-1", customer_code: "CUST-001", legal_name: "Northwind", display_name: null, customer_type: "prospect", industry: null, primary_email: null, primary_phone: null, account_owner_user_id: null, status: "active", created_at: "2026-10-09T00:00:00Z", updated_at: "2026-10-09T00:00:00Z" };

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenChange = vi.fn();
  render(<QueryClientProvider client={queryClient}><OpportunityDialog open onOpenChange={onOpenChange} customers={[customer]} contacts={[]} enquiries={[]} /></QueryClientProvider>);
  return { queryClient, onOpenChange };
}

function renderControlledDialog(sourceEnquiry?: Parameters<typeof OpportunityDialog>[0]["sourceEnquiry"]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Harness() {
    const [open, setOpen] = useState(true);
    return <QueryClientProvider client={queryClient}><button type="button" onClick={() => setOpen(true)}>Open proposal</button><OpportunityDialog open={open} onOpenChange={setOpen} customers={[customer]} contacts={[]} enquiries={sourceEnquiry ? [sourceEnquiry] : []} sourceEnquiry={sourceEnquiry} /></QueryClientProvider>;
  }
  render(<Harness />);
  return { queryClient };
}

beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterAll(() => {
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
});

async function completeRequiredFields() {
  fireEvent.click(screen.getAllByRole("combobox")[0]);
  fireEvent.click(await screen.findByRole("option", { name: "CUST-001 · Northwind" }));
  fireEvent.change(screen.getByPlaceholderText("Possible / proposed project name"), { target: { value: "Manual proposal name" } });
  fireEvent.change(screen.getAllByPlaceholderText("Unknown / To be confirmed")[0], { target: { value: "Medical" } });
  fireEvent.change(screen.getAllByPlaceholderText("Unknown / To be confirmed")[1], { target: { value: "Controller" } });
  fireEvent.change(screen.getByPlaceholderText(/What development is proposed/), { target: { value: "Manual scope retained after a partial result" } });
  fireEvent.change(screen.getByPlaceholderText("Controlled summary of the proposed product need."), { target: { value: "Manual requirement retained after a partial result" } });
}

afterEach(() => {
  cleanup();
  createEnquiry.mockReset();
  createOpportunity.mockReset();
  saveSpecification.mockReset();
});

describe("OpportunityDialog partial-save recovery", () => {
  it("retains a known opportunity and manual inputs after specification failure without creating it again", async () => {
    createOpportunity.mockResolvedValue({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
    saveSpecification.mockRejectedValue(new Error("Specification transport lost"));
    renderDialog();
    await completeRequiredFields();

    fireEvent.submit(screen.getByRole("button", { name: "Save proposed project" }).closest("form") as HTMLFormElement);

    expect((await screen.findByRole("alert")).textContent).toContain("Opportunity OPPORTUNITY-2026-0099 was saved");
    expect(screen.getByDisplayValue("Manual proposal name")).toBeTruthy();
    expect(screen.getByDisplayValue("Manual scope retained after a partial result")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reconciliation required" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.submit(screen.getByRole("button", { name: "Reconciliation required" }).closest("form") as HTMLFormElement);
    expect(createOpportunity).toHaveBeenCalledTimes(1);
    expect(saveSpecification).toHaveBeenCalledTimes(1);
  });

  it("keeps completed writes separate from a failed refresh and retries only the existing read", async () => {
    const user = userEvent.setup();
    createOpportunity.mockResolvedValue({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
    saveSpecification.mockResolvedValue({ specificationId: "spec-1", versionId: "version-1", specificationNumber: "MASTER-2026-0099", versionNumber: 1, readback: "confirmed" });
    const { queryClient, onOpenChange } = renderDialog();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockRejectedValueOnce(new Error("Overview unavailable")).mockResolvedValueOnce(undefined);
    await completeRequiredFields();

    fireEvent.submit(screen.getByRole("button", { name: "Save proposed project" }).closest("form") as HTMLFormElement);

    expect((await screen.findByRole("alert")).textContent).toContain("Sales data refresh failed: Overview unavailable");
    expect(screen.getByText(/Proposed project OPPORTUNITY-2026-0099 completed with MASTER-2026-0099 rev 1/)).toBeTruthy();
    expect(createOpportunity).toHaveBeenCalledTimes(1);
    expect(saveSpecification).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Retry sales refresh" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(createOpportunity).toHaveBeenCalledTimes(1);
    expect(saveSpecification).toHaveBeenCalledTimes(1);
  });

  it("resets a completed proposal only after its successful refresh closes, then allows a fresh proposal on reopen", async () => {
    const user = userEvent.setup();
    createOpportunity.mockResolvedValue({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
    saveSpecification.mockResolvedValue({ specificationId: "spec-1", versionId: "version-1", specificationNumber: "MASTER-2026-0099", versionNumber: 1, readback: "confirmed" });
    const { queryClient } = renderControlledDialog();
    vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue(undefined);
    await completeRequiredFields();

    fireEvent.submit(screen.getByRole("button", { name: "Save proposed project" }).closest("form") as HTMLFormElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Open proposal" }));
    expect(screen.getByRole("button", { name: "Save proposed project" })).toBeTruthy();
    expect(screen.queryByText(/completed with MASTER-2026-0099/)).toBeNull();
    expect(screen.queryByDisplayValue("Manual proposal name")).toBeNull();
  });

  it("blocks partial-save dismissal and retains the manual proposal for recovery", async () => {
    const user = userEvent.setup();
    createOpportunity.mockResolvedValue({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
    saveSpecification.mockRejectedValue(new Error("Specification transport lost"));
    renderControlledDialog();
    await completeRequiredFields();

    fireEvent.submit(screen.getByRole("button", { name: "Save proposed project" }).closest("form") as HTMLFormElement);
    await screen.findByRole("alert", { name: "" });
    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/cannot be closed while its Master Specification outcome is unverified/)).toBeTruthy();
    expect(screen.getByDisplayValue("Manual proposal name")).toBeTruthy();
    expect(screen.getByDisplayValue("Manual scope retained after a partial result")).toBeTruthy();
  });

  it("uses a synchronous in-flight lock so two submissions create only one opportunity", async () => {
    let resolveCreate: ((value: { id: string; opportunityNumber: string }) => void) | undefined;
    createOpportunity.mockImplementation(() => new Promise((resolve) => { resolveCreate = resolve; }));
    saveSpecification.mockResolvedValue({ specificationId: "spec-1", versionId: "version-1", specificationNumber: "MASTER-2026-0099", versionNumber: 1, readback: "confirmed" });
    renderDialog();
    await completeRequiredFields();
    const form = screen.getByRole("button", { name: "Save proposed project" }).closest("form") as HTMLFormElement;

    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(createOpportunity).toHaveBeenCalledTimes(1);
    resolveCreate?.({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
    await waitFor(() => expect(saveSpecification).toHaveBeenCalledTimes(1));
  });
});
it("saves linked enquiry parameters with proposal wizard overrides", async () => {
  createOpportunity.mockResolvedValue({ id: "opportunity-1", opportunityNumber: "OPPORTUNITY-2026-0099" });
  saveSpecification.mockResolvedValue({ specificationNumber: "MASTER-2026-0099", versionNumber: 1, readback: "confirmed" });
  renderControlledDialog({
    id: "linked-enquiry", enquiry_number: "ENQ-001", customer,
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    requirement_summary: "Pilot\n\nSelected Master Parameters (2):\nINT-0012: Old region\nINT-0047: 24 V",
    application: null, product_type: null, estimated_volume: null, expected_timeline: null,
    next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  });
  await completeRequiredFields();
  const proposalName = screen.getByPlaceholderText("Possible / proposed project name");
  fireEvent.change(proposalName, { target: { value: "Manual proposal" } });
  const summary = screen.getByPlaceholderText("Controlled summary of the proposed product need.");
  fireEvent.change(summary, { target: { value: "Manual requirement" } });
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));

  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
  const bridgeId = new URL(frame.src).searchParams.get("bridge");
  const message = {
    origin: window.location.origin,
    data: {
      bridgeId,
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { voltageSystem: "24V", masterRequirements: { "INT-0012": "Example region" } },
    },
  };

  fireEvent(window, new MessageEvent("message", {
    ...message, source: frame.contentWindow,
    data: { ...message.data, wizardConfiguration: { masterRequirementsOnly: true, masterRequirements: {} } },
  }));
  expect(screen.getByText(/No parameters transferred/)).toBeTruthy();
  expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBe(frame);
  fireEvent(window, new MessageEvent("message", { ...message, source: window }));
  expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBeTruthy();
  fireEvent(window, new MessageEvent("message", { ...message, source: frame.contentWindow }));

  await waitFor(() => expect(screen.queryByTitle("Auto-Guided Requirement Wizard")).toBeNull());
  const form = proposalName.closest("form")!;
  const values = new FormData(form);
  expect(values.get("name")).toBe("Manual proposal");
  expect(values.get("requirementSummary")).toBe("Manual requirement");
  expect(values.get("powerAndUnits")).toContain("24V");
  expect(screen.getByText("Selected wizard parameters (2)")).toBeTruthy();
  expect(screen.getByText("INT-0012")).toBeTruthy();
  expect(screen.getByDisplayValue("Example region")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Value for INT-0012"), { target: { value: " " } });
  fireEvent.submit(form);
  expect(createOpportunity).not.toHaveBeenCalled();
  expect(saveSpecification).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Value for INT-0012"), { target: { value: "Reviewed region" } });
  fireEvent.click(screen.getByLabelText("Include INT-0047"));
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const reopened = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  const send = vi.spyOn(reopened.contentWindow!, "postMessage");
  fireEvent.load(reopened);
  confirmRestore(reopened);
  expect(send).toHaveBeenCalledWith({
    type: "SSM_GUIDED_RESTORE_SELECTIONS",
    bridgeId,
    rows: [
      { id: "INT-0012", value: "Reviewed region", included: true },
      { id: "INT-0047", value: "24 V", included: false },
    ],
  }, window.location.origin);
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: reopened.contentWindow,
    data: { ...message.data, wizardConfiguration: { masterRequirements: { "INT-0012": "Reviewed region" } } },
  }));
  expect(createOpportunity).not.toHaveBeenCalled();

  fireEvent.submit(form);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(createOpportunity).toHaveBeenCalledTimes(1);
  expect(saveSpecification).toHaveBeenCalledExactlyOnceWith({
    data: expect.objectContaining({
      opportunityId: "opportunity-1",
      draft: expect.objectContaining({
        proposedName: "Manual proposal",
        requirementSummary: "Manual requirement",
        powerAndUnits: expect.stringContaining("24V"),
        guidedParameters: [{ id: "INT-0012", value: "Reviewed region" }],
      }),
    }),
  });
  fireEvent.click(screen.getByRole("button", { name: "Open proposal" }));
  expect(screen.queryByDisplayValue("Reviewed region")).toBeNull();
  expect(screen.queryByDisplayValue("Manual proposal")).toBeNull();
});

it("saves the guided New Enquiry as an enquiry only", async () => {
  const queryClient = new QueryClient();
  const close = vi.fn();
  const onSaved = vi.fn();
  createEnquiry.mockResolvedValue({ id: "enquiry-1" });
  render(
    <QueryClientProvider client={queryClient}>
      <EnquiryDialog open onOpenChange={close} onSaved={onSaved} customers={[]} contacts={[]} employees={[]} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByPlaceholderText(/What is being requested/), {
    target: { value: "Customer needs a pilot batch." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
  const original = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin,
    source: frame.contentWindow,
    data: {
      bridgeId: new URL(frame.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { masterRequirements: { "INT-0047": "x".repeat(2001) } },
    },
  }));
  expect(screen.getByText(/INT-0047 exceeds 2,000/)).toBeTruthy();
  expect(original.value).toBe("Customer needs a pilot batch.");
  expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBe(frame);
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin,
    source: frame.contentWindow,
    data: {
      bridgeId: new URL(frame.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: {
        masterRequirements: Object.fromEntries(
          Array.from({ length: 100 }, (_, index) => ["INT-" + String(index + 1).padStart(4, "0"), "Detailed customer requirement for review"]),
        ),
      },
    },
  }));
  expect(screen.getByText(/The enquiry summary is too long/)).toBeTruthy();
  expect(original.value).toBe("Customer needs a pilot batch.");
  expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBe(frame);
  expect(createEnquiry).not.toHaveBeenCalled();
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin,
    source: frame.contentWindow,
    data: {
      bridgeId: new URL(frame.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { voltageSystem: "24V", masterRequirements: { "INT-0012": "Example region" } },
    },
  }));
  await waitFor(() => expect(screen.queryByTitle("Auto-Guided Requirement Wizard")).toBeNull());
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  expect(summary.value).toContain("Customer needs a pilot batch.");
  expect(summary.value).toContain("INT-0012: Example region");
  expect(screen.getByText("Review selected parameters")).toBeTruthy();
  const rowInput = screen.getByRole("textbox", { name: "Review INT-0012" });
  fireEvent.change(rowInput, { target: { value: "Reviewed region" } });
  fireEvent.blur(rowInput);
  expect(summary.value).toContain("INT-0012: Reviewed region");
  expect(screen.getAllByRole("table")).toHaveLength(1);
  expect(screen.queryByText(/Saved selections/)).toBeNull();
  const filter = screen.getByRole("searchbox", { name: "Filter requirements" });
  fireEvent.change(filter, {target: {value: "unmatched-search"}});
  expect(screen.getByText("0 of 1 selected parameters")).toBeTruthy();
  expect(new FormData(summary.form!).get("review-INT-0012")).toBe("Reviewed region");
  fireEvent.change(filter, {target: {value: "Reviewed region"}});
  fireEvent.change(summary, { target: { value: summary.value.replace("Example region", "Reviewed region") } });
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const retry = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  const post = vi.spyOn(retry.contentWindow!, "postMessage");
  fireEvent.load(retry);
  confirmRestore(retry);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({
    rows: [{ id: "INT-0012", value: "Reviewed region", included: true }],
  }), window.location.origin);
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: retry.contentWindow,
    data: {
      bridgeId: new URL(retry.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { masterRequirements: { "INT-0012": "Reviewed region", "INT-0047": "24 V" } },
    },
  }));
  expect(summary.value.match(/Selected Master Parameters/g)).toHaveLength(1);
  expect(summary.value).toContain("Customer needs a pilot batch.");
  expect(summary.value).toContain("INT-0012: Reviewed region");
  expect(screen.getByText("1 of 2 selected parameters")).toBeTruthy();
  expect(new FormData(summary.form!).get("review-INT-0047")).toBe("24 V");
  fireEvent.change(filter, {target: {value: ""}});
  expect(summary.value).toContain("INT-0047: 24 V");
  fireEvent.submit(summary.form!);
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith("enquiry-1"));
  expect(createEnquiry).toHaveBeenCalledExactlyOnceWith({
    data: expect.objectContaining({ requirementSummary: summary.value.trim() }),
  });
  expect(createOpportunity).not.toHaveBeenCalled();
  expect(saveSpecification).not.toHaveBeenCalled();
});

it("retries only the read after an enquiry has been saved", async () => {
  const client = new QueryClient();
  const refresh = vi.spyOn(client, "invalidateQueries")
    .mockRejectedValueOnce(new Error("Read unavailable"))
    .mockResolvedValueOnce(undefined);
  const onSaved = vi.fn();
  createEnquiry.mockReset().mockResolvedValue({ id: "saved-enquiry" });
  render(
    <QueryClientProvider client={client}>
      <EnquiryDialog open onOpenChange={vi.fn()} onSaved={onSaved} customers={[]} contacts={[]} employees={[]} />
      <Toaster />
    </QueryClientProvider>,
  );
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  fireEvent.change(summary, { target: { value: "24 V input" } });
  fireEvent.submit(summary.form!);
  const retry = await screen.findByRole("button", { name: "Retry refresh" });
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith("saved-enquiry"));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(createEnquiry).toHaveBeenCalledTimes(1);
});
it("clears a mismatched enquiry and preserves manual proposal edits on customer changes", () => {
  const client = new QueryClient();
  const other = { ...customer, id: "customer-2", customer_code: "CUST-002", legal_name: "Contoso" };
  const detail = {
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    application: null, product_type: null, estimated_volume: null, expected_timeline: null,
    next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  };
  const enquiries = [
    { ...detail, id: "enquiry-1", enquiry_number: "ENQ-001", customer, requirement_summary: "Northwind pilot\n\nSelected Master Parameters (1):\nINT-0012: Example region" },
    { ...detail, id: "enquiry-2", enquiry_number: "ENQ-002", customer: other, requirement_summary: "Contoso pilot" },
  ] satisfies Parameters<typeof OpportunityDialog>[0]["enquiries"];
  render(
    <QueryClientProvider client={client}>
      <OpportunityDialog open onOpenChange={vi.fn()} customers={[customer, other]} contacts={[]} enquiries={enquiries} sourceEnquiry={enquiries[0]} />
    </QueryClientProvider>,
  );
  const [customerSelect, , enquirySelect] = screen.getAllByRole("combobox");
  const summary = screen.getByPlaceholderText("Controlled summary of the proposed product need.") as HTMLTextAreaElement;
  function choose(select: HTMLElement, name: RegExp) {
    fireEvent.click(select);
    fireEvent.click(screen.getByRole("option", { name }));
  }

  choose(customerSelect, /Northwind/);
  choose(enquirySelect, /ENQ-001/);
  expect(summary.value).toBe(enquiries[0].requirement_summary);
  expect(screen.getByText("Selected wizard parameters (1)")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: frame.contentWindow,
    data: {
      bridgeId: new URL(frame.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { voltageSystem: "24V", masterRequirements: { "INT-0047": "24 V" } },
    },
  }));
  expect(screen.getByText("INT-0047")).toBeTruthy();
  const power = summary.form!.elements.namedItem("powerAndUnits") as HTMLInputElement;
  expect(power.value).toContain("24V");
  choose(customerSelect, /Contoso/);
  expect(screen.queryByText("INT-0047")).toBeNull();
  expect(power.value).toBe("");
  expect(enquirySelect.textContent).toContain("No linked enquiry");
  expect(summary.value).toBe("");
  expect(screen.queryByText("Selected wizard parameters (1)")).toBeNull();

  choose(enquirySelect, /ENQ-002/);
  expect(summary.value).toBe("Contoso pilot");
  fireEvent.change(summary, { target: { value: "Manually reviewed requirements" } });
  choose(customerSelect, /Northwind/);
  expect(enquirySelect.textContent).toContain("No linked enquiry");
  expect(summary.value).toBe("Manually reviewed requirements");
});
it("retries a stalled restore with the current draft and requires confirmation from the replacement wizard", () => {
  vi.useFakeTimers();
  try {
    const rows = [{ id: "INT-0012", value: "Reviewed region", included: true }];
    const apply = vi.fn();
    render(<GuidedRequirementWizardDialog open readSelections={() => rows} onApplyDraft={apply} onOpenChange={vi.fn()} />);
    const frame = () => screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
    const previous = frame().contentWindow;
    act(() => vi.advanceTimersByTime(12001));
    fireEvent.click(screen.getByText("Retry wizard"));
    const current = frame().contentWindow!;
    expect(current).not.toBe(previous);
    const post = vi.spyOn(current, "postMessage");
    fireEvent.load(frame());
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ rows }), window.location.origin);
    const bridgeId = new URL(frame().src).searchParams.get("bridge");
    const confirm = (source: Window | null) => fireEvent(window, new MessageEvent("message", {
      source, origin: window.location.origin, data: { type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId },
    }));
    confirm(previous);
    fireEvent(window, new MessageEvent("message", {source: current, origin: window.location.origin,
      data: {type:"SSM_GUIDED_REQUIREMENT_DRAFT", bridgeId, wizardConfiguration:{masterRequirements:{"INT-0012":"Other"}}},
    }));
    expect(apply).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({error:true}), window.location.origin);
    act(() => vi.advanceTimersByTime(12001));
    expect(screen.getByText("Retry wizard")).toBeTruthy();
    confirm(current);
    expect(screen.queryByText("Retry wizard")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("only removes the last enquiry parameter on an explicit matching removal and preserves surrounding notes", () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <EnquiryDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} customers={[]} contacts={[]} employees={[]} />
  </QueryClientProvider>);
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  const initial = "Pilot batch\n\nSelected Master Parameters (1):\nINT-0047: 24 V\n\nAdditional Guided Details:\n- Outdoor";
  fireEvent.change(summary, { target: { value: initial } });
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
  const send = (removedSelectionIds?: string[]) => fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: frame.contentWindow,
    data: { bridgeId: new URL(frame.src).searchParams.get("bridge"), type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      removedSelectionIds, wizardConfiguration: { masterRequirements: {} } },
  }));
  send();
  expect(summary.value).toBe(initial);
  send(["INT-0001"]);
  expect(summary.value).toBe(initial);
  send(["INT-0047"]);
  expect(summary.value).not.toContain("Selected Master Parameters");
  expect(summary.value).not.toContain("24 V");
  expect(summary.value).toContain("Pilot batch");
  expect(summary.value).toContain("Additional Guided Details:\n- Outdoor");
});

it("reopens the saved enquiry once and flags audit and readback issues instead of asking for a second save", async () => {
  createEnquiry.mockResolvedValueOnce({ id: "saved-42", enquiryNumber: "ENQ-42", activityConfirmed: false, summaryConfirmed: false });
  const onSaved = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <EnquiryDialog open onOpenChange={vi.fn()} onSaved={onSaved} customers={[]} contacts={[]} employees={[]} />
    <Toaster />
  </QueryClientProvider>);
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  fireEvent.change(summary, { target: { value: "Pilot run" } });
  fireEvent.submit(summary.form!);
  expect(await screen.findByText("Enquiry saved · ENQ-42")).toBeTruthy();
  expect(screen.getByText(/original summary.*reconcile the activity log.*Do not submit again/)).toBeTruthy();
  expect(onSaved).toHaveBeenCalledExactlyOnceWith("saved-42");
  expect(createEnquiry).toHaveBeenCalledTimes(1);
});

it("carries Sales demo selections through customer linking and proposal review without changing the enquiry", async () => {
  const auth = await import("@/lib/demo-auth");
  const { fetchSalesOverview } = await import("@/lib/sales");
  const { SalesEnquiryWithSettings } = await import("./SalesEnquiryWithSettings");
  const demo = auth.loginAsTestAccount(auth.DEPARTMENT_TEST_ACCOUNTS.find(account => account.id === "sales")!);
  const onSaved = vi.fn();
  try {
    render(<QueryClientProvider client={new QueryClient()}>
      <SalesEnquiryWithSettings actor={demo.user.id} open onOpenChange={vi.fn()} onSaved={onSaved}
        customers={[]} contacts={[]} employees={[]} />
    </QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
    const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
    expect(new URL(frame.src).searchParams.get("intakeGroups")).toBe("1,2,3,4,5,6,7");
    const graphical = {
      "INT-0007": "Commercial truck", "INT-0012": "India",
      "INT-0046": "Raw vehicle supply", "INT-0427": "Commercial truck",
    };
    fireEvent(window, new MessageEvent("message", {
      origin: window.location.origin, source: frame.contentWindow,
      data: { bridgeId: new URL(frame.src).searchParams.get("bridge"), type: "SSM_GUIDED_REQUIREMENT_DRAFT",
        wizardConfiguration: { masterRequirements: { ...graphical, "INT-0047": "24 V" } } },
    }));
    for (const [name, value] of Object.entries({
      estimatedVolume: "200 units", expectedTimeline: "Six weeks",
      nextAction: "Confirm prototype schedule", nextActionDate: "2027-01-15",
    })) {
      fireEvent.change(document.querySelector('input[name="' + name + '"]')!, { target: { value } });
    }
    fireEvent.click(screen.getByText("Save demo draft"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(createEnquiry).not.toHaveBeenCalled();
    const id = onSaved.mock.calls[0][0];
    const saved = (await fetchSalesOverview()).enquiries.find(row => row.id === id);
    expect(saved?.requirement_summary).toContain("INT-0047: 24 V");
    cleanup();
    const { EnquiryDetail } = await import("./EnquiryDetail");
    const onLinked = vi.fn();
    render(<EnquiryDetail enquiry={saved!} customers={[customer]} onLinked={onLinked} onStartProposal={vi.fn()} onOpenChange={vi.fn()} />);
    expect(screen.queryByText("Start proposed project")).toBeNull();
    fireEvent.change(screen.getByLabelText("Demo customer"), { target: { value: customer.id } });
    fireEvent.click(screen.getByText("Link demo customer"));
    expect(onLinked).toHaveBeenCalledOnce();
    const linked = (await fetchSalesOverview()).enquiries.find(row => row.id === id);
    expect(linked?.customer?.id).toBe(customer.id);
    expect(linked?.requirement_summary).toEqual(saved?.requirement_summary);
    expect(screen.getByText(/Demo draft · Only in this tab/)).toBeTruthy();
    expect(screen.getByText("200 units")).toBeTruthy();
    expect(screen.getByText("Six weeks")).toBeTruthy();
    expect(screen.getByText("Confirm prototype schedule")).toBeTruthy();
    expect(screen.getByText("2027-01-15").getAttribute("datetime")).toBe("2027-01-15");
    expect(screen.getByRole("cell", { name: "24 V" })).toBeTruthy();
    cleanup();
    const start = vi.fn();
    render(<EnquiryDetail enquiry={linked!} customers={[customer]} onStartProposal={start} onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByText("Start proposed project"));
    expect(start).toHaveBeenCalledWith(linked);
    cleanup();

    const close = vi.fn();
    const showSaved = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}>
      <OpportunityDialog actor={demo.user.id} onDemoSaved={showSaved} open onOpenChange={close}
        sourceEnquiry={start.mock.calls[0][0]} enquiries={[linked!]} customers={[customer]} contacts={[]} />
    </QueryClientProvider>);
    for (const [key, answer] of Object.entries(graphical)) {
      expect(screen.getByLabelText("Value for " + key)).toHaveProperty("value", answer);
    }
    const value = screen.getByLabelText("Value for INT-0047") as HTMLTextAreaElement;
    expect(value.value).toBe("24 V");
    fireEvent.change(value, { target: { value: "12 V" } });
    fireEvent.change(screen.getByPlaceholderText("Possible / proposed project name"), { target: { value: "Demo controller" } });
    fireEvent.submit(screen.getByText("Save proposed project").closest("form")!);
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    const overview = await fetchSalesOverview();
    const proposal = overview.opportunities.find(o => o.enquiry_id === id);
    expect(proposal?.name).toBe("Demo controller");
    expect(overview.enquiries.find(e => e.id === id)?.requirement_summary).toEqual(saved?.requirement_summary);
    expect(createOpportunity).not.toHaveBeenCalled();
    expect(saveSpecification).not.toHaveBeenCalled();
    cleanup();
    const { DemoProposalDetail } = await import("./DemoProposalDetail");
    expect(showSaved).toHaveBeenCalledWith(expect.objectContaining({ id: proposal!.id }));
    const openSource = vi.fn();
    render(<DemoProposalDetail actor={demo.user.id} id={proposal!.id} onClose={vi.fn()}
      sourceEnquiry={linked} onOpenSourceEnquiry={openSource} />);
    fireEvent.click(screen.getByText("Parameter differences · 1"));
    expect(screen.getByText("INT-0047 · Changed")).toBeTruthy();
    expect(screen.getByText("Enquiry · 24 V")).toBeTruthy();
    expect(screen.getByText("Specification · 12 V")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "Open source enquiry"}));
    expect(openSource).toHaveBeenCalledOnce();
    expect(screen.getByRole("rowheader", { name: /What is the nominal voltage/ })).toBeTruthy();
    expect(screen.getByText("Unit · V")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Product Requirements Specification" })).toBeTruthy();
    expect(screen.getAllByRole("cell", { name: "Commercial truck" })).toHaveLength(2);
    expect(screen.getByRole("cell", { name: "India" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Raw vehicle supply" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "12 V" })).toBeTruthy();
    expect(screen.queryByRole("cell", { name: "24 V" })).toBeNull();
    const readRows = () => screen.getAllByRole("rowheader").map(header => [header.textContent, header.nextElementSibling?.textContent]);
    const prsRows = readRows();
    fireEvent.click(screen.getByRole("button", { name: "DVP preview" }));
    expect(screen.getByRole("heading", { name: "Design Verification Plan" })).toBeTruthy();
    expect(readRows()).toEqual(prsRows);
    expect(screen.getAllByText("To be planned")).toHaveLength(5);
    expect(screen.getByText("Unit · V")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "PRS preview" }));
    expect(screen.queryByText("To be planned")).toBeNull();
    expect(readRows()).toEqual(prsRows);
    auth.clearStoredTestSession();
    auth.setStoredTestSession(demo.account);
    expect((await fetchSalesOverview()).opportunities.some(o => o.id === proposal!.id)).toBe(false);
    expect((await fetchSalesOverview()).enquiries.some(row => row.id === id)).toBe(false);
  } finally {
    auth.clearStoredTestSession();
  }
}, 20000);

it("keeps linked proposal answers in the demo session without calling live creation handlers", async () => {
  const auth = await import("@/lib/demo-auth");
  const { fetchSalesOverview } = await import("@/lib/sales");
  const { DemoProposalDetail } = await import("./DemoProposalDetail");
  const demo = auth.setStoredTestSession(auth.DEPARTMENT_TEST_ACCOUNTS[0]);
  const close = vi.fn();
  const source = {
    id: "demo-enquiry-a", enquiry_number: "DEMO-1", customer,
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    requirement_summary: "Pilot\n\nSelected Master Parameters (1):\nINT-0047: 24 V",
    application: null, product_type: null, estimated_volume: null, expected_timeline: null,
    next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  };
  try {
    render(<QueryClientProvider client={new QueryClient()}>
      <OpportunityDialog actor={demo.user.id} open onOpenChange={close}
        sourceEnquiry={source} enquiries={[source]} customers={[customer]} contacts={[]} />
    </QueryClientProvider>);
    await completeRequiredFields();
    fireEvent.submit(screen.getByText("Save proposed project").closest("form")!);
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(createOpportunity).not.toHaveBeenCalled();
    expect(saveSpecification).not.toHaveBeenCalled();
    const row = (await fetchSalesOverview()).opportunities.find(item => item.enquiry_id === source.id);
    expect(row?.name).toBe("Manual proposal name");
    cleanup();
    render(<DemoProposalDetail actor={demo.user.id} id={row!.id} onClose={vi.fn()} />);
    expect(screen.getByRole("cell", { name: "24 V" })).toBeTruthy();
    auth.clearStoredTestSession();
    auth.setStoredTestSession(demo.account);
    expect((await fetchSalesOverview()).opportunities.some(item => item.id === row!.id)).toBe(false);
  } finally {
    auth.clearStoredTestSession();
  }
});

it("attaches the specification to the committed opportunity even when audit confirmation is missing", async () => {
  createOpportunity.mockResolvedValueOnce({ id: "existing", opportunityNumber: "OP-42", activityConfirmed: false });
  saveSpecification.mockResolvedValueOnce({ versionId: "v42", specificationId: "s42", specificationNumber: "SPEC-42", versionNumber: 1, readback: "mismatch" });
  const { onOpenChange } = renderDialog();
  render(<Toaster />);
  await completeRequiredFields();
  fireEvent.submit(screen.getByRole("button", { name: "Save proposed project" }).closest("form")!);
  expect(await screen.findByText("Check the activity log for OP-42")).toBeTruthy();
  expect((await screen.findByRole("button", {name:"Verify saved revision"}))).toBeTruthy();
  expect(screen.getAllByText(/SPEC-42 rev 1 saved.*Saved content differs/).length).toBeGreaterThan(0);
  expect(onOpenChange).not.toHaveBeenCalled();
  verify.mockResolvedValueOnce("unavailable").mockResolvedValueOnce("confirmed");
  await userEvent.click(screen.getByRole("button", {name:"Verify saved revision"}));
  expect(await screen.findByText(/Saved content could not be verified/)).toBeTruthy();
  expect(onOpenChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", {name:"Verify saved revision"}));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(verify).toHaveBeenCalledWith(expect.objectContaining({
    versionId:"v42", specificationId:"s42", customerId:customer.id, opportunityId:"existing",
  }));
  expect(saveSpecification).toHaveBeenCalledExactlyOnceWith({
    data: expect.objectContaining({ opportunityId: "existing", expectedVersion: 0 }),
  });
  expect(createOpportunity).toHaveBeenCalledOnce();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("selects the matching customer when Sales starts with a known contact", async () => {
  createEnquiry.mockResolvedValueOnce({ id: "saved" });
  const contact = { id: "person", customer_id: customer.id, full_name: "Pat", job_title: null, email: null,
    phone: null, mobile: null, is_primary: true, is_active: true };
  render(<QueryClientProvider client={new QueryClient()}>
    <EnquiryDialog open onOpenChange={vi.fn()} customers={[customer]} contacts={[contact]} employees={[]} />
  </QueryClientProvider>);
  fireEvent.click(screen.getAllByRole("combobox")[1]);
  fireEvent.click(await screen.findByRole("option", { name: "Pat · CUST-001" }));
  expect(screen.getAllByRole("combobox")[0].textContent).toContain("Northwind");
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  fireEvent.change(summary, { target: { value: "Pilot batch" } });
  fireEvent.submit(summary.form!);
  await waitFor(() => expect(createEnquiry).toHaveBeenCalledWith({
    data: expect.objectContaining({ contactId: contact.id, customerId: customer.id }),
  }));
});

it.each([true, false])("only carries an active enquiry contact into the proposal (active %s)", async active => {
  const contact = { id: "person", customer_id: customer.id, full_name: "Pat", job_title: null,
    email: null, mobile: null, phone: null, is_primary: true, is_active: active };
  const source = {
    id: "enquiry", enquiry_number: "ENQ-1", contact_id: contact.id, customer,
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    requirement_summary: "Pilot", application: null, product_type: null, estimated_volume: null,
    expected_timeline: null, next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  };
  createOpportunity.mockResolvedValue({ id: "opp", opportunityNumber: "OP-1" });
  saveSpecification.mockResolvedValue({ specificationNumber: "MS-1", versionNumber: 1, readback: "confirmed" });
  render(<QueryClientProvider client={new QueryClient()}>
    <OpportunityDialog open onOpenChange={vi.fn()} sourceEnquiry={source} enquiries={[source]}
      customers={[customer]} contacts={[contact, { ...contact, id: "other", full_name: "Sam", is_active: true }]} />
  </QueryClientProvider>);
  if (active) expect(screen.getAllByRole("combobox")[1].textContent).toContain("Pat");
  else expect(screen.getByText(/enquiry contact is unavailable/)).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Possible / proposed project name"), { target: { value: "Pilot project" } });
  fireEvent.submit(screen.getByText("Save proposed project").closest("form")!);
  await waitFor(() => expect(createOpportunity).toHaveBeenCalledWith({
    data: expect.objectContaining({ contactId: active ? "person" : null, enquiryId: "enquiry" }),
  }));
});

it("keeps incomplete wizard rows editable without creating an enquiry", () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <EnquiryDialog open onOpenChange={vi.fn()} customers={[]} contacts={[]} employees={[]} />
  </QueryClientProvider>);
  const summary = screen.getByPlaceholderText(/What is being requested/) as HTMLTextAreaElement;
  for (const value of [
    "Selected Master Parameters (2):\nINT-0012: Asia",
    "Selected Master Parameters (2):\nINT-0012: Asia\nINT-0012: Europe",
    "Selected Master Parameters (x):\nINT-0012: Asia\nSelected Master Parameters (1):\nINT-0047: 24 V",
  ]) {
    fireEvent.change(summary, { target: { value } });
    fireEvent.submit(summary.form!);
    expect(summary.value).toBe(value);
    expect(createEnquiry).not.toHaveBeenCalled();
  }
});

it("does not silently drop incomplete linked requirements into a proposal", async () => {
  renderControlledDialog({
    id: "linked-enquiry", enquiry_number: "ENQ-001", customer,
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    requirement_summary: "Pilot\n\nSelected Master Parameters (2):\nINT-0012: Old region",
    application: null, product_type: null, estimated_volume: null, expected_timeline: null,
    next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  });
  await completeRequiredFields();
  fireEvent.submit(screen.getByText("Save proposed project").closest("form")!);
  expect(createOpportunity).not.toHaveBeenCalled();
  expect(saveSpecification).not.toHaveBeenCalled();
});

it("reconciles explicit wizard removals without reintroducing linked enquiry answers", async () => {
  renderControlledDialog({
    id: "linked-enquiry", enquiry_number: "ENQ-001", customer,
    source: "manual", enquiry_date: "2026-10-09", priority: "medium", status: "draft",
    requirement_summary: "Pilot\n\nSelected Master Parameters (2):\nINT-0012: India\nINT-0047: 24 V",
    application: null, product_type: null, estimated_volume: null, expected_timeline: null,
    next_action: null, next_action_date: null, notes: null,
    created_at: customer.created_at, updated_at: customer.updated_at,
  });
  await completeRequiredFields();
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
    return screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  };
  const send = (frame: HTMLIFrameElement, ids: string[], values: Record<string, string>) => {
    confirmRestore(frame);
    fireEvent(window, new MessageEvent("message", {
      origin: window.location.origin, source: frame.contentWindow,
      data: {
        bridgeId: new URL(frame.src).searchParams.get("bridge"),
        type: "SSM_GUIDED_REQUIREMENT_DRAFT", restoredSelectionIds: ids,
        removedSelectionIds: Object.keys(values).length ? undefined : ids,
        wizardConfiguration: { masterRequirements: values },
      },
    }));
  };
  const included = (id: string) => (screen.getByLabelText("Include " + id) as HTMLInputElement).checked;
  const first = open();
  send(first, ["INT-0012"], { "INT-0012": "Wrong" });
  expect(screen.getByText(/proposal selection changed/)).toBeTruthy();
  send(first, ["INT-0012", "INT-0047"], { "INT-0012": "EU" });
  expect(included("INT-0047")).toBe(false);
  expect(screen.getByDisplayValue("EU")).toBeTruthy();
  send(open(), ["INT-0012"], {});
  expect(included("INT-0012")).toBe(false);
  expect(included("INT-0047")).toBe(false);
  expect(screen.getByDisplayValue("EU")).toBeTruthy();
  send(open(), [], { "INT-0047": "12 V" });
  expect(included("INT-0012")).toBe(false);
  expect(included("INT-0047")).toBe(true);
  expect(screen.getByDisplayValue("12 V")).toBeTruthy();
  expect(createOpportunity).not.toHaveBeenCalled();
});

function confirmRestore(frame: HTMLIFrameElement) {
  fireEvent(window, new MessageEvent("message", {
    source: frame.contentWindow, origin: window.location.origin,
    data: { type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId: new URL(frame.src).searchParams.get("bridge") },
  }));
}

it("links an active customer to the original enquiry and refreshes without replaying the write",async()=>{
  const { EnquiryDetail } = await import("./EnquiryDetail");
  const buyer = {...customer,id:"11111111-1111-4111-8111-111111111111"};
  const draft = {id:"22222222-2222-4222-8222-222222222222", status:"draft", requirement_summary:"Reviewed intake",
    enquiry_number:"E-1",updated_at:"2026-09-01T00:00:00Z"} as import("@/lib/sales").SalesEnquiry;
  const refresh=vi.fn();
  linkCustomer.mockResolvedValue({activityConfirmed:true});
  render(<EnquiryDetail enquiry={draft} customers={[buyer,{...buyer,id:draft.id,is_sample:true,legal_name:"Sample buyer"}]}
    onLinked={refresh} onStartProposal={vi.fn()} onOpenChange={vi.fn()} />);
  expect(screen.queryByText(/Sample buyer/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Existing customer"),{target:{value:buyer.id}});
  fireEvent.click(screen.getByText("Link customer to draft"));
  fireEvent.click(await screen.findByText("Refresh enquiry"));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(linkCustomer).toHaveBeenCalledExactlyOnceWith({data:{customerId:buyer.id,enquiryId:draft.id,updatedAt:draft.updated_at}});
  expect(screen.getByText("Reviewed intake")).toBeTruthy();
});

it("opens only the verified proposal in the current Sales register after a read-only retry", async () => {
  const settings = await import("./useIntakePolicy");
  const policy = vi.spyOn(settings,"useIntakePolicy").mockReturnValue({policy:undefined, failed:false, retry:vi.fn()});
  try {
    const client = new QueryClient();
    const open = vi.fn();
    const item = {id:"opp", customer, enquiry_id:null};
    const spec = {id:"spec", opportunity_id:"opp", current_version:1, customer_id:customer.id};
    const overview = (version:number) => client.setQueryData(["sales_overview","seller"], {
      opportunities:[item], masterSpecifications:[{...spec,current_version:version}],
    });
    overview(2);
    createOpportunity.mockResolvedValue({id:"opp",opportunityNumber:"OP-5"});
    saveSpecification.mockResolvedValue({specificationId:"spec",versionId:"v1",specificationNumber:"S-5",versionNumber:1,readback:"confirmed"});
    render(<QueryClientProvider client={client}><OpportunityDialog actor="seller" onVerified={open} open
      onOpenChange={vi.fn()} customers={[customer]} contacts={[]} enquiries={[]} /></QueryClientProvider>);
    await completeRequiredFields();
    fireEvent.submit(screen.getByText("Save proposed project").closest("form")!);
    await screen.findByText(/not both visible/);
    expect(open).not.toHaveBeenCalled();
    overview(1);
    fireEvent.click(screen.getByText("Retry sales refresh"));
    await waitFor(()=>expect(open).toHaveBeenCalledExactlyOnceWith(item));
    expect(createOpportunity).toHaveBeenCalledTimes(1);
    expect(saveSpecification).toHaveBeenCalledTimes(1);
  } finally { policy.mockRestore(); }
});

it("includes the focused parameter value when submitting an enquiry without blur", async () => {
  createEnquiry.mockReset().mockResolvedValue({ id: "focused-enquiry" });
  render(<QueryClientProvider client={new QueryClient()}>
    <EnquiryDialog open onOpenChange={vi.fn()} customers={[]} contacts={[]} employees={[]} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Guided Requirement Wizard" }));
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  confirmRestore(frame);
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin, source: frame.contentWindow,
    data: { bridgeId: new URL(frame.src).searchParams.get("bridge"),
      type: "SSM_GUIDED_REQUIREMENT_DRAFT",
      wizardConfiguration: { masterRequirements: { "INT-0012": "Original value" } } },
  }));
  await waitFor(() => expect(screen.queryByTitle("Auto-Guided Requirement Wizard")).toBeNull());
  const row = screen.getByRole("textbox", { name: "Review INT-0012" });
  fireEvent.change(row, { target: { value: "Updated value" } });
  fireEvent.submit(row.closest("form")!);
  await waitFor(() => expect(createEnquiry).toHaveBeenCalledTimes(1));
  expect(createEnquiry).toHaveBeenCalledWith({ data: expect.objectContaining({
    requirementSummary: expect.stringContaining("INT-0012: Updated value"),
  }) });
});

it("reopens the saved demo enquiry from the active overview and starts the next enquiry clean", async () => {
  const auth = await import("@/lib/demo-auth");
  const store = await import("@/lib/demo-enquiries");
  const { salesOverviewQueryOptions } = await import("@/lib/sales-overview-query");
  const { SalesEnquiryWithSettings } = await import("./SalesEnquiryWithSettings");
  const { EnquiryDetail } = await import("./EnquiryDetail");
  const actor = auth.loginAsTestAccount(auth.DEPARTMENT_TEST_ACCOUNTS.find(account => account.id === "sales")!).user.id;
  const client = new QueryClient();
  function Overview() {
    const sales = useQuery(salesOverviewQueryOptions(actor));
    const [open, setOpen] = useState(true);
    const [selected, select] = useState<string | null>(null);
    if (!sales.data) return null;
    return <>
      <button onClick={() => setOpen(true)}>Start another enquiry</button>
      <SalesEnquiryWithSettings actor={actor} open={open} onOpenChange={setOpen} onSaved={select}
        customers={sales.data.customers} contacts={[]} employees={[]} />
      <EnquiryDetail actorId={actor} canEdit enquiry={sales.data.enquiries.find(row => row.id === selected) ?? null}
        onOpenChange={next => { if (!next) select(null); }} />
    </>;
  }
  try {
    render(<QueryClientProvider client={client}><Overview /></QueryClientProvider>);
    const summary = await screen.findByPlaceholderText(/What is being requested/);
    fireEvent.change(summary, {target:{value:"Pilot batch\n\nSelected Master Parameters (1):\nINT-0047: 24 V"}});
    fireEvent.change(screen.getByLabelText("Review INT-0047"), {target:{value:"12 V"}});
    fireEvent.click(screen.getByText("Save demo draft"));
    fireEvent.click(await screen.findByText("Edit draft requirements"));
    const answer = await screen.findByLabelText("Review INT-0047") as HTMLTextAreaElement;
    expect(answer.value).toBe("12 V");
    fireEvent.change(answer, {target:{value:"48 V"}});
    fireEvent.click(screen.getByText("Save changes"));
    expect(await screen.findByText("48 V")).toBeTruthy();
    fireEvent.keyDown(document, {key:"Escape"});
    fireEvent.click(await screen.findByText("Start another enquiry"));
    expect((await screen.findByPlaceholderText(/What is being requested/) as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByLabelText("Review INT-0047")).toBeNull();
    expect(store.demoEnquiries(actor)).toHaveLength(1);
    expect(reviseDraft).not.toHaveBeenCalled();
    expect(createEnquiry).not.toHaveBeenCalled();
  } finally { cleanup(); client.clear(); auth.clearStoredTestSession(); store.resetDemoEnquiries(); }
});

it("keeps unsent selections mounted until the user explicitly discards them", () => {
  const close = vi.fn();
  const apply = vi.fn();
  render(<GuidedRequirementWizardDialog open onOpenChange={close} onApplyDraft={apply} />);
  const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
  Object.assign(frame.contentWindow!, { hasUnsentWizardChanges: () => true });
  fireEvent.click(screen.getByRole("button", {name:"Close"}));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Keep editing"));
  expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBe(frame);
  fireEvent.keyDown(document, {key:"Escape"});
  fireEvent.click(screen.getByText("Discard changes"));
  expect(close).toHaveBeenCalledWith(false);
  expect(apply).not.toHaveBeenCalled();
});
