/** @vitest-environment jsdom */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
afterEach(cleanup);
import { OpportunityDetail } from "./OpportunityDetail";
const { from, saveRevision } = vi.hoisted(() => ({ from: vi.fn(), saveRevision: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({ ...await importOriginal<typeof import("@tanstack/react-start")>(), useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/master-specifications.functions", () => ({ saveMasterSpecification: saveRevision }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc: async () => ({data:{revision: 4, groups:[2,6]}}) } }));

const handover = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sales-handover.functions", () => ({
  readSalesHandoverEnquiry: async () => "2026-10-10T00:00:00Z",
  submitSalesFeasibilityHandover: handover,
}));

const opportunity = {
  id: "opportunity-id",
  opportunity_number: "OPPORTUNITY-2026-0013",
  enquiry_id: null,
  name: "Tracker controller",
  stage: "requirement_pending",
  status: "active",
  priority: "medium",
  application: "Fleet tracking",
  product_type: "Tracker",
  nda_required: false,
  estimated_volume: "20",
  target_timeline: null,
  next_action: "Internal review",
  next_action_date: null,
  customer: {
    id: "customer-id",
    legal_name: "OEM Tracker",
    customer_code: "CUSTOMER-2026-0001",
    is_sample: true,
  },
};

describe("OpportunityDetail", () => {
  it("shows one tabbed workspace with source pins and no invented feasibility route", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <OpportunityDetail
          opportunity={opportunity}
          specification={{
            id: "spec-id",
            opportunity_id: "opportunity-id",
            customer_id: "customer-id",
            specification_number: "MASTER-2026-0001",
            title: "Tracker",
            status: "active",
            current_version: 1,
          }}
          requirements={[]}
          reviews={[]}
          departments={[]}
          employees={[]}
          feasibilityProvenance={{
            available: false,
            error: "Immutable feasibility provenance is unavailable.",
          }}
          onViewSpecification={() => undefined}
          onOpenChange={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "Overview" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Customer inputs" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Feasibility" })).toBeTruthy();
    expect(screen.getByText("Project status")).toBeTruthy();
    expect(
      screen.getByText(/A project can only be created through the approved baseline/i),
    ).toBeTruthy();
  });
});
it("opens the integrated shared analysis and its explicit UI example from the opportunity", async () => {
  const user = userEvent.setup();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <OpportunityDetail
        opportunity={opportunity}
        specification={null}
        requirements={[]}
        reviews={[]}
        departments={[]}
        employees={[]}
        feasibilityProvenance={{ available: false, error: "Source not installed" }}
        onViewSpecification={() => undefined}
        onOpenChange={() => undefined}
        allowExample={true}
      />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Open shared analysis" }));
  expect(screen.getByRole("heading", { name: "Requirements to a shared decision" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Try example layout" }));
  expect(screen.getAllByRole("heading", { name: "Client-visible highlight" })).toHaveLength(4);
  expect(screen.getByText("UI example · not saved to the portal.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Client preview" }));
  expect(screen.queryByRole("heading", { name: "Assigned reviews" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Review status" })).toBeNull();
});

it.each(["feasibility", "handover"] as const)(
  "opens directly at the %s row shortcut",
  (initialView) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <OpportunityDetail
          initialView={initialView}
          opportunity={opportunity}
          specification={null}
          requirements={[]}
          reviews={[]}
          departments={[]}
          employees={[]}
          feasibilityProvenance={{ available: false, error: "Not installed" }}
          onViewSpecification={() => undefined}
          onOpenChange={() => undefined}
        />
      </QueryClientProvider>,
    );
    if (initialView === "handover") {
      expect(screen.getByRole("dialog", { name: "Send for feasibility" })).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Send for feasibility" }).hasAttribute("disabled"),
      ).toBe(true);
    } else {
      expect(screen.getByRole("tab", { name: "Feasibility" }).getAttribute("aria-selected")).toBe(
        "true",
      );
      expect(
        screen.getByRole("heading", { name: "Requirements to a shared decision" }),
      ).toBeTruthy();
    }
  },
);

it("prepares multiple distinct teams without enabling submission", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OpportunityDetail
        initialView="handover"
        opportunity={opportunity}
        specification={null}
        requirements={[]}
        reviews={[]}
        departments={[
          { id: "hardware", name: "Hardware", code: null },
          { id: "firmware", name: "Firmware", code: null },
        ]}
        employees={[
          { user_id: "reviewer-a", display_name: "Reviewer A", official_email: null },
          { user_id: "reviewer-b", display_name: "Reviewer B", official_email: null },
        ]}
        feasibilityProvenance={{ available: false, error: "Not installed" }}
        onViewSpecification={() => undefined}
        onOpenChange={() => undefined}
      />
    </QueryClientProvider>,
  );
  expect(
    (screen.getByRole("button", { name: "Add department" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await user.selectOptions(screen.getByLabelText("Department 1"), "hardware");
  await user.selectOptions(screen.getByLabelText("Intended reviewer 1"), "reviewer-a");
  await user.click(screen.getByRole("button", { name: "Add department" }));
  const secondDepartment = screen.getByLabelText("Department 2") as HTMLSelectElement;
  expect(
    secondDepartment.querySelector<HTMLOptionElement>('option[value="hardware"]')?.disabled,
  ).toBe(true);
  const secondReviewer = screen.getByLabelText("Intended reviewer 2") as HTMLSelectElement;
  expect(
    secondReviewer.querySelector<HTMLOptionElement>('option[value="reviewer-a"]')?.disabled,
  ).toBe(true);
  await user.selectOptions(secondDepartment, "firmware");
  await user.selectOptions(secondReviewer, "reviewer-b");
  expect(
    (screen.getByRole("button", { name: "Send for feasibility" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await user.click(screen.getByRole("button", { name: "Remove team 1" }));
  expect((screen.getByLabelText("Department 1") as HTMLSelectElement).value).toBe("firmware");
  expect(screen.queryByLabelText("Department 2")).toBeNull();
});

it.each([
  ["customer-id", true],
  ["different-customer", false],
] as const)(
  "scopes saved baseline drafts to the opportunity customer %s",
  async (customerId, visible) => {
    const user = userEvent.setup();
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(["opportunity-specification-version", "sales-user", "spec-id", 3], {
      id: "version-3",
      version_number: 3,
      specification_data: {
        proposedName: "Tracker controller",
        customerOrInternalOwner: "OEM Tracker",
        industryApplication: "Fleet tracking",
        productFamily: "Tracker",
        developmentScope: "Pilot",
        workstreams: ["HARDWARE"],
        requirementSummary: "Supply and interface requirements",
        powerAndUnits: "12 V",
        interfaces: "CAN",
        connectivityAndGnss: "GNSS",
        environmentAndIp: "To be confirmed",
        volumes: "20",
        schedule: "To be confirmed",
        requestedStandards: "To be confirmed",
        exclusions: "To be confirmed",
        guidedParameters: [{ id: "INT-0001", value: "12 V nominal" }],
      },
    });

    const workspace = (revision: number) => (
      <QueryClientProvider client={client}>
        <OpportunityDetail
          actorId="sales-user"
          opportunity={opportunity}
          specification={{
            id: "spec-id",
            opportunity_id: opportunity.id,
            customer_id: customerId,
            specification_number: "MASTER-2026-0001",
            title: "Tracker",
            status: "active",
            current_version: revision,
          }}
          requirements={[]}
          reviews={[]}
          departments={[]}
          employees={[]}
          feasibilityProvenance={{ available: false, error: null }}
          onViewSpecification={() => undefined}
          onOpenChange={() => undefined}
        />
      </QueryClientProvider>
    );

    const view = render(workspace(3));
    await user.click(screen.getByRole("tab", { name: "Customer inputs" }));
    if (!visible) {
      expect(screen.getByText(/Check the Master Specification link/)).toBeTruthy();
      expect(screen.queryByText("Open source view")).toBeNull();
      expect(screen.queryByText("Edit as new revision")).toBeNull();
      expect(screen.queryByText("Add Master Specification")).toBeNull();
      expect(screen.queryByRole("button", { name: "PRS preview" })).toBeNull();
      return;
    }

    await user.click(screen.getByRole("button", { name: "Edit as new revision" }));
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value", "12 V nominal");
    expect(screen.getByLabelText("Include INT-0001")).toHaveProperty("checked", true);

    expect(
      screen.getByRole("heading", { name: "Product Requirements Specification" }),
    ).toBeTruthy();
    expect(screen.getByRole("cell", { name: "12 V nominal" })).toBeTruthy();
    expect(screen.getByText("Volumes", { selector: "dt" })).toBeTruthy();
    expect(screen.getByText("Schedule", { selector: "dt" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Preview client scope" }));
    expect(screen.queryByText("Volumes", { selector: "dt" })).toBeNull();
    expect(screen.queryByText("Schedule", { selector: "dt" })).toBeNull();
    expect(screen.getByRole("cell", { name: "12 V nominal" })).toBeTruthy();
    expect(screen.getByText("MASTER-2026-0001 · revision 3 · Client scope preview")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back to internal review" }));
    expect(screen.getByLabelText("Internal Sales estimates")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "DVP preview" }));
    expect(screen.getByRole("heading", { name: "Design Verification Plan" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "To be planned" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "12 V nominal" })).toBeTruthy();
    expect(screen.getByText("MASTER-2026-0001 · revision 3 · Internal review")).toBeTruthy();
    saveRevision.mockResolvedValueOnce({
      specificationId: "spec-id", versionId: "version-4", versionNumber: 4, specificationNumber: "MASTER-2026-0001",
    });
    fireEvent.change(screen.getByLabelText("Value for INT-0001"), { target: { value: " " } });
    expect(screen.getByText(/Enter a value for INT-0001/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save new revision" }).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Include INT-0001"));
    expect(screen.getByText("Removed · INT-0001")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Include INT-0001"));
    fireEvent.change(screen.getByLabelText("Value for INT-0001"), { target: { value: "24 V nominal" } });
    expect(screen.getByText("Previous value · 12 V nominal")).toBeTruthy();
    expect(screen.getByText("New value · 24 V nominal")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add parameters from wizard" }));
    const frame = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
    fireEvent(window, new MessageEvent("message", {
      source: frame.contentWindow, origin: window.location.origin,
      data: { type: "SSM_GUIDED_SELECTIONS_RESTORED", bridgeId: new URL(frame.src).searchParams.get("bridge") },
    }));
    expect(new URL(frame.src).searchParams.get("intakeGroups")).toBe("2,6");
    fireEvent(window, new MessageEvent("message", {
      source: frame.contentWindow, origin: window.location.origin,
      data: {
        type: "SSM_GUIDED_REQUIREMENT_DRAFT",
        bridgeId: new URL(frame.src).searchParams.get("bridge"),
        wizardConfiguration: { masterRequirements: { "INT-0001": "12 V nominal", "INT-0012": "India" } },
      },
    }));
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value", "24 V nominal");
    expect(screen.getByText("Added · INT-0012")).toBeTruthy();
    expect(screen.getByLabelText("Value for INT-0012")).toHaveProperty("value", "India");
    expect(saveRevision).not.toHaveBeenCalled();
    const applyReviewed = async (restoredSelectionIds: string[], masterRequirements: Record<string, string>) => {
      await user.click(screen.getByRole("button", { name: "Add parameters from wizard" }));
      const wizard = screen.getByTitle("Auto-Guided Requirement Wizard") as HTMLIFrameElement;
      const bridgeId = new URL(wizard.src).searchParams.get("bridge");
      const send = (data: object) => fireEvent(window, new MessageEvent("message", {
        source: wizard.contentWindow, origin: window.location.origin, data: { ...data, bridgeId },
      }));
      send({ type: "SSM_GUIDED_SELECTIONS_RESTORED" });
      if (restoredSelectionIds.length === 2) {
        send({ type: "SSM_GUIDED_REQUIREMENT_DRAFT", restoredSelectionIds,
          wizardConfiguration: { masterRequirements: { "INT-0001": " ", "INT-0012": "Europe" } } });
        expect(screen.getByText(/Check blank or invalid parameter rows/)).toBeTruthy();
        expect(screen.getByTitle("Auto-Guided Requirement Wizard")).toBe(wizard);
      }
      send({ type: "SSM_GUIDED_REQUIREMENT_DRAFT", restoredSelectionIds,
        removedSelectionIds: Object.keys(masterRequirements).length ? undefined : restoredSelectionIds,
        wizardConfiguration: { masterRequirements } });
    };
    await applyReviewed(["INT-0001", "INT-0012"], { "INT-0012": "Europe" });
    expect(screen.getByLabelText("Include INT-0001")).toHaveProperty("checked", false);
    expect(screen.getByLabelText("Value for INT-0012")).toHaveProperty("value", "Europe");
    await applyReviewed(["INT-0012"], {});
    expect(screen.getByLabelText("Include INT-0012")).toHaveProperty("checked", false);
    await applyReviewed([], { "INT-0001": "24 V nominal", "INT-0012": "India" });
    expect(screen.getByLabelText("Include INT-0001")).toHaveProperty("checked", true);
    expect(screen.getByLabelText("Value for INT-0012")).toHaveProperty("value", "India");
    expect(saveRevision).not.toHaveBeenCalled();
    await user.click(screen.getByText("Specification details"));
    fireEvent.change(screen.getByLabelText("Power / units"), { target: { value: "24 V" } });
    fireEvent.change(screen.getByLabelText("What changed in this revision?"), { target: { value: "Updated supply" } });
    await user.click(screen.getByRole("button", { name: "Save new revision" }));
    await screen.findByRole("button", { name: "Retry refresh" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit as new revision" }).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "PRS preview" })).toBeNull();
    expect(screen.queryByRole("button", { name: "DVP preview" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open source view" })).toHaveProperty("disabled", true);
    const prior = client.getQueryData<{ specification_data: Record<string, unknown> }>(["opportunity-specification-version", "sales-user", "spec-id", 3]);
    client.setQueryData(["opportunity-specification-version", "sales-user", "spec-id", 4], {
      id: "version-4", version_number: 4,
      specification_data: { ...prior?.specification_data, guidedParameters: [{ id: "INT-0001", value: "24 V nominal" }, { id: "INT-0012", value: "India" }] },
    });
    view.rerender(workspace(4));
    expect(screen.getByRole("cell", { name: "24 V nominal" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open source view" })).toHaveProperty("disabled", false);
    await user.click(screen.getByRole("button", { name: "Edit as new revision" }));
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value", "24 V nominal");
    expect(screen.getByLabelText("Value for INT-0012")).toHaveProperty("value", "India");
    expect(saveRevision).toHaveBeenCalledExactlyOnceWith({
      data: expect.objectContaining({ expectedVersion: 3, draft: expect.objectContaining({
        powerAndUnits: "24 V",
        interfaces: "CAN",
        guidedParameters: [{ id: "INT-0001", value: "24 V nominal" }, { id: "INT-0012", value: "India" }],
      }) }),
    });
  },
);

it("loads submitted rows for the displayed customer and exact requirement revision", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const selected = { id: "requirement-1", requirement_number: "REQ-1", opportunity_id: opportunity.id,
    customer_id: "customer-id", title: "Client tracker", status: "submitted", current_revision: 3,
    customer_reference: null, updated_at: "2026-12-20T00:00:00Z" };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { requirement_data: { description: "Prototype request", intakePolicy:{revision:7,groups:[2,6]}, guidedParameters: [{id:"INT-0001",value:"Added answer"},{ id: "INT-0012", value: "Submitted region", question: "Original market?", unit: "Region" }] } },
      error: null,
    }),
  };
  from.mockReturnValue(query);
  try {
    render(
      <QueryClientProvider client={client}>
        <OpportunityDetail actorId="sales-user" opportunity={opportunity} specification={null}
          requirements={[selected, { ...selected, id: "other-requirement", customer_id: "other", title: "Another customer" }]}
          reviews={[]} departments={[]} employees={[]}
          feasibilityProvenance={{ available: false, error: null }}
          onViewSpecification={() => undefined} onOpenChange={() => undefined} />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("tab", { name: "Customer inputs" }));
    expect(screen.queryByText(/Another customer/)).toBeNull();
    const details = screen.getByText(/REQ-1 · Client tracker · Rev 3/).closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(await screen.findByText("Submitted region")).toBeTruthy();
    expect(screen.getByText("Prototype request")).toBeTruthy();
    expect(screen.getByText("Original market?")).toBeTruthy();
    expect(screen.getByText("Unit · Region")).toBeTruthy();
    expect(screen.getByText("Intake revision 7 · Groups 2, 6")).toBeTruthy();
    const search = screen.getByLabelText("Search submitted parameters");
    fireEvent.change(search,{target:{value:"original market"}});
    expect(screen.getByText("1 of 2 submitted parameters")).toBeTruthy();
    expect(screen.queryByText("Added answer")).toBeNull();
    expect(query.maybeSingle).toHaveBeenCalledTimes(1);
    query.maybeSingle.mockResolvedValueOnce({
      data:{requirement_data:{description:"Earlier request",guidedParameters:[
        {id:"INT-0012",question:"Which market?",unit:"Country",value:"North"},
        {id:"INT-0002",question:"Old option",unit:"V",value:"12"},
      ]}},error:null
    });
    await user.click(screen.getByRole("button",{name:"Compare with revision 2"}));
    expect(await screen.findByText("Parameter differences (3)")).toBeTruthy();
    expect(screen.getByText("INT-0001 · Added")).toBeTruthy();
    expect(screen.getByText("INT-0002 · Removed")).toBeTruthy();
    expect(screen.getByText("INT-0012 · Changed")).toBeTruthy();
    expect(screen.getByText("Previous · Which market? · North · Country")).toBeTruthy();
    expect(screen.getByText(/Unit changed. No conversion applied/)).toBeTruthy();
    expect(query.eq).toHaveBeenCalledWith("revision_number",2);
    expect(from).toHaveBeenCalledWith("customer_requirement_revisions");
    expect(query.eq).toHaveBeenCalledWith("requirement_id", "requirement-1");
    expect(query.eq).toHaveBeenCalledWith("revision_number", 3);
  } finally {
    from.mockReset();
  }
});

it.each([
  { label: "missing revision", data: null },
  { label: "different customer", data: { requirement_data: { summary: "Wrong customer", source: {
    opportunity_id: opportunity.id, customer_id: "different", master_specification_version_id: "v1",
    master_specification_version_number: 1,
  } } } },
  { label: "empty payload", data: { requirement_data: {} } },
  { label: "invalid value", data: { requirement_data: { guidedParameters: [{ id: "INT-0012", value: "" }] } } },
  { label: "duplicate IDs", data: { requirement_data: { guidedParameters: [
    { id: "INT-0012", value: "First" }, { id: "INT-0012", value: "Second" },
  ] } } },
])("reports $label and retries the original customer revision", async ({ data }) => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const selected = { id: "requirement-1", requirement_number: "REQ-1", opportunity_id: opportunity.id,
    customer_id: "customer-id", title: "Client tracker", status: "submitted", current_revision: 3,
    customer_reference: null, updated_at: "2026-12-20T00:00:00Z" };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data, error: null })
      .mockResolvedValueOnce({ data: { requirement_data: { ...(data === null ? { summary: "Sales review notes", source: {
        opportunity_id: opportunity.id, customer_id: "customer-id", master_specification_version_id: "v1",
        master_specification_version_number: 1,
      } } : { description: "Handwritten client notes" }) } }, error: null }),
  };
  from.mockReturnValue(query);
  try {
    render(
      <QueryClientProvider client={client}>
        <OpportunityDetail actorId="sales-user" opportunity={opportunity} specification={null}
          requirements={[selected, { ...selected, id: "other-requirement", customer_id: "other", title: "Another customer" }]}
          reviews={[]} departments={[]} employees={[]}
          feasibilityProvenance={{ available: false, error: null }}
          onViewSpecification={() => undefined} onOpenChange={() => undefined} />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("tab", { name: "Customer inputs" }));
    expect(screen.queryByText(/Another customer/)).toBeNull();
    const details = screen.getByText(/REQ-1 · Client tracker · Rev 3/).closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    const empty = "No guided parameters are available for this revision.";
    expect(await screen.findByText(/Submitted parameters could not be loaded/)).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(data === null ? "Sales review notes" : "Handwritten client notes")).toBeTruthy();
    if (data === null) expect(screen.getByText(/Sales handoff · Master Specification rev 1/)).toBeTruthy();
    expect(screen.getByText(empty)).toBeTruthy();
    expect(query.maybeSingle).toHaveBeenCalledTimes(2);
    expect(from).toHaveBeenCalledWith("customer_requirement_revisions");
    expect(query.eq).toHaveBeenCalledWith("requirement_id", "requirement-1");
    expect(query.eq).toHaveBeenCalledWith("revision_number", 3);
  } finally {
    from.mockReset();
  }
});

it("keeps historical and missing specification evidence out of current analysis", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rows = [1, 2].map(n => ({
    id: String(n), requirement_id: "req", source_revision_id: String(n), source_revision_number: n,
    department_id: "hw", reviewer_user_id: "eng", status: "feasible_with_conditions",
    assumptions: "Supply " + n, risks: "Heat " + n,
  } as import("@/lib/sales").FeasibilityReview));
  render(<QueryClientProvider client={client}>
    <OpportunityDetail initialView="feasibility" opportunity={opportunity} specification={null}
      requirements={[{ id: "req", opportunity_id: opportunity.id, customer_id: "customer-id", current_revision: 2 } as import("@/lib/sales").CustomerRequirement]}
      reviews={rows} departments={[]} employees={[]}
      feasibilityProvenance={{ available: false, error: "Not installed" }}
      onViewSpecification={() => undefined} onOpenChange={() => undefined} />
  </QueryClientProvider>);
  for (const text of ["Revision 1 · Other revision", "Revision unverified", "Supply 1", "Heat 1", "0 recorded assignments"])
    expect(screen.getByText(text)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Client preview" }));
  expect(screen.queryByText("Heat 1")).toBeNull();
  expect(screen.queryByText("Revision 2 · Current")).toBeNull();
});

it("retries membership lookup, filters by department and resets reviewer when switching teams", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const range = vi.fn().mockResolvedValueOnce({data:null,count:null,error:"offline"})
    .mockImplementation(async (start:number) => ({
      data:[{id:String(start),user_id:"person-"+start,display_name:"Member "+start,
        employee_departments:[{department_id:start === 0 ? "hw" : "fw"}]}],count:2,error:null,
    }));
  const query = {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),not:vi.fn().mockReturnThis(),
    order:vi.fn().mockReturnThis(),range};
  from.mockReturnValue(query);
  render(<QueryClientProvider client={client}>
    <OpportunityDetail actorId="sales-actor" initialView="handover" opportunity={opportunity}
      specification={null} requirements={[]} reviews={[]}
      departments={["hw","fw","qa"].map(id=>({id,name:id,code:null}))}
      employees={[{user_id:"outsider",display_name:"Other",official_email:null}]}
      feasibilityProvenance={{available:false,error:"Unavailable"}}
      onViewSpecification={()=>undefined} onOpenChange={()=>undefined} />
  </QueryClientProvider>);
  await user.click(await screen.findByText("Retry memberships"));
  expect(query.eq).toHaveBeenCalledWith("employment_status","ACTIVE");
  expect(range).toHaveBeenCalledTimes(3);
  const department = screen.getByLabelText("Department 1");
  const reviewer = screen.getByLabelText("Intended reviewer 1") as HTMLSelectElement;
  await user.selectOptions(department,"hw");
  expect(Array.from(reviewer.options,o=>o.value)).toEqual(["","person-0"]);
  await user.selectOptions(reviewer,"person-0");
  await user.selectOptions(department,"fw");
  expect(reviewer.value).toBe("");
  expect(Array.from(reviewer.options,o=>o.value)).toEqual(["","person-1"]);
  await user.selectOptions(department,"qa");
  expect(screen.getByText(/No active reviewers/)).toBeTruthy();
  expect(screen.getByRole("button",{name:"Send for feasibility"}).hasAttribute("disabled")).toBe(true);
});

it("retries only Sales refresh after confirmed reviewer assignment", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(["opportunity-specification-version", "sales-user", "spec-id", 3], {
      id: "version-3",
      version_number: 3,
      specification_data: {
        proposedName: "Tracker controller",
        customerOrInternalOwner: "OEM Tracker",
        industryApplication: "Fleet tracking",
        productFamily: "Tracker",
        developmentScope: "Pilot",
        workstreams: ["HARDWARE"],
        requirementSummary: "Supply and interface requirements",
        powerAndUnits: "12 V",
        interfaces: "CAN",
        connectivityAndGnss: "GNSS",
        environmentAndIp: "To be confirmed",
        volumes: "20",
        schedule: "To be confirmed",
        requestedStandards: "To be confirmed",
        exclusions: "To be confirmed",
        guidedParameters: [{ id: "INT-0001", value: "12 V nominal" }],
      },
    });


  client.setQueryData(["sales-reviewer-directory","sales-user"], {data:[
    {id:"employee",user_id:"member",display_name:"Reviewer",employee_departments:[{department_id:"hw"}]},
  ]});
  const invalidate = vi.spyOn(client,"invalidateQueries").mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  handover.mockResolvedValue({requirement_id:"req",review_ids:["review"],replayed:false});
  render(<QueryClientProvider client={client}><OpportunityDetail
    actorId="sales-user" initialView="handover" opportunity={{...opportunity,enquiry_id:"enquiry"}}
    specification={{id:"spec-id",opportunity_id:opportunity.id,customer_id:"customer-id",
      specification_number:"SPEC-3", title:"Tracker",status:"active",current_version:3}}
    departments={[{id:"hw",name:"Hardware",code:null}]} employees={[]} requirements={[]} reviews={[]}
    feasibilityProvenance={{available:true,error:null}} onViewSpecification={()=>undefined} onOpenChange={()=>undefined}
  /></QueryClientProvider>);
  await screen.findByText("Source verified");
  await user.selectOptions(screen.getByLabelText("Department 1"),"hw");
  await user.selectOptions(screen.getByLabelText("Intended reviewer 1"),"member");
  await user.click(screen.getByRole("button",{name:"Send for feasibility"}));
  const retry = await screen.findByRole("button",{name:"Retry Sales refresh"});
  expect(screen.getByText("Handover confirmed").hasAttribute("disabled")).toBe(true);
  expect(screen.queryByText("Retry handover")).toBeNull();
  await user.click(retry);
  expect(invalidate).toHaveBeenCalledTimes(2);
  expect(invalidate).toHaveBeenCalledWith({queryKey:["sales_overview","sales-user"]},{throwOnError:true});
  expect(handover).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText("Department 1")).toBeNull();
});

const eligibility = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/lib/sales-project-start.functions", () => ({
  readSalesProjectStartEligibility: eligibility,
  readSalesDirectPilotReadiness: async () => false,
  startSalesResearchProject: vi.fn(),
}));

it("checks every active baseline for the matching customer and current requirement revision only", async () => {
  const requirements = ["first", "second", "foreign"].map(id => ({
    id, requirement_number: id, customer_id: id === "foreign" ? "other" : "customer-id",
    current_revision: 3, opportunity_id: opportunity.id, status: "submitted", title: id,
    customer_reference: null, updated_at: "2026-10-10",
  }));
  const baselines = ["first", "second", "foreign", "old", "inactive"].map(id => ({
    id, baseline_number: "BL-" + id, requirement_id: ["old", "inactive"].includes(id) ? "first" : id,
    revision_number: id === "old" ? 2 : 3, status: id === "inactive" ? "superseded" : "active",
    approved_at: "2026-10-11",
  }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OpportunityDetail actorId="sales-user" opportunity={opportunity} specification={null}
        requirements={requirements} baselines={baselines} reviews={[]} employees={[]} departments={[]}
        feasibilityProvenance={{available:false,error:null}} onViewSpecification={() => undefined}
        onOpenChange={() => undefined} />
    </QueryClientProvider>
  );
  expect(await screen.findByText("Approved baseline BL-first")).toBeTruthy();
  expect(await screen.findByText("Approved baseline BL-second")).toBeTruthy();
  expect(eligibility.mock.calls).toEqual([
    [{data:{baselineId:"first"}}], [{data:{baselineId:"second"}}],
  ]);
});

vi.mock("@tanstack/react-router", async (load) => ({
  ...await load<typeof import("@tanstack/react-router")>(),
  Link: ({params, children}: {params: {projectId: string}; children: React.ReactNode}) =>
    <a href={"/projects/" + params.projectId}>{children}</a>,
}));

it("retains the verified project link after kickoff and hides it for mismatched or inaccessible records", async () => {
  const client = new QueryClient();
  const requirement = { id:"req", customer_id:"customer-id", opportunity_id:opportunity.id,
    requirement_number:"REQ-12", current_revision:5, title:"Product", status:"submitted",
    updated_at:"2026-10-11", customer_reference:null };
  const project = { id:"project", name:"Device", requirement_baseline_id:"bl", customer_id:"customer-id",
    opportunity_id:opportunity.id } as import("@/lib/projects").Project;
  const workspace = (projects: typeof project[] | null, started = true) => (
    <QueryClientProvider client={client}>
      <OpportunityDetail actorId="sales-user" opportunity={opportunity} specification={null}
        requirements={[requirement]} baselines={[{id:"bl", baseline_number:"BL-1", requirement_id:"req",
          revision_number:started ? 4 : 5, approved_at:"2026-10-10", status:started ? "project_initiated" : "active"}]}
        handovers={started ? [{id:"ho", baseline_id:"bl", project_id:"project", status:"completed",
          initiated_at:"2026-10-11", handover_notes:null}] : []}
        clientProjects={projects} reviews={[]} employees={[]} departments={[]}
        feasibilityProvenance={{available:false,error:null}} onViewSpecification={() => undefined}
        onOpenChange={() => undefined} />
    </QueryClientProvider>
  );
  const view = render(workspace([], false));
  expect(await screen.findByText("Approved baseline BL-1")).toBeTruthy();
  view.rerender(workspace([project]));
  expect(screen.getByText("Started from BL-1 · REQ-12 · revision 4")).toBeTruthy();
  expect(screen.getByRole("link", {name:"Open project"}).getAttribute("href")).toBe("/projects/project");
  expect(screen.queryByText("Start project")).toBeNull();
  for (const rows of [null, [{...project, customer_id:"another"}], [{...project,id:"other"}],
    [{...project,requirement_baseline_id:"wrong"}], [project, project]]) {
    view.rerender(workspace(rows));
    expect(screen.queryByText("Open project")).toBeNull();
    expect(screen.queryByText(/Device/)).toBeNull();
    expect(screen.getByText(/project access could not be verified/)).toBeTruthy();
  }
});

it("adds only compatible missing client answers to a local specification draft", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const selected = { id: "requirement-1", requirement_number: "REQ-1", opportunity_id: opportunity.id,
    customer_id: "customer-id", title: "Client tracker", status: "submitted", current_revision: 3,
    customer_reference: null, updated_at: "2026-12-20T00:00:00Z" };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { requirement_data: { description: "Prototype request", intakePolicy:{revision:7,groups:[2,6]}, guidedParameters: [{id:"INT-0001",value:"Added answer",question:"What is the customer company name?",unit:"Text / Choice"},{ id: "INT-0012", value: "Submitted region", question: "Original market?", unit: "Region" }] } },
      error: null,
    }),
  };
  from.mockReturnValue(query);
  try {
    render(
      <QueryClientProvider client={client}>
        <OpportunityDetail actorId="sales-user" opportunity={opportunity} specification={null}
          requirements={[selected, { ...selected, id: "other-requirement", customer_id: "other", title: "Another customer" }]}
          reviews={[]} departments={[]} employees={[]}
          feasibilityProvenance={{ available: false, error: null }}
          onViewSpecification={() => undefined} onOpenChange={() => undefined} />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("tab", { name: "Customer inputs" }));
    expect(screen.queryByText(/Another customer/)).toBeNull();
    await user.click(screen.getByRole("button",{name:"Add Master Specification"}));
    const picker = screen.getByRole("combobox",{name:/Customer answers for this specification/});
    await user.selectOptions(picker, screen.getByRole("option",{name:/REQ-1 · Rev 3/}));
    const add = await screen.findByRole("button",{name:"Add missing answers (1)"});
    expect(screen.getByText(/Check question and unit manually · INT-0012/)).toBeTruthy();
    await user.click(add);
    expect(screen.getByText("Reviewed REQ-1 rev 3")).toBeTruthy();
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value","Added answer");
    expect(screen.queryByLabelText("Value for INT-0012")).toBeNull();
    fireEvent.change(screen.getByLabelText("Value for INT-0001"), {target:{value:"Sales draft answer"}});
    await user.click(screen.getByText("Review existing answers (1)"));
    expect(screen.getByText("Draft · Sales draft answer")).toBeTruthy();
    expect(screen.getByText("Customer · Added answer · Text / Choice")).toBeTruthy();
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value","Sales draft answer");
    await user.click(screen.getByLabelText("Include INT-0001"));
    expect(screen.queryByRole("button",{name:"Use customer answer for INT-0001"})).toBeNull();
    await user.click(screen.getByLabelText("Include INT-0001"));
    await user.click(screen.getByRole("button",{name:"Use customer answer for INT-0001"}));
    expect(screen.getByLabelText("Value for INT-0001")).toHaveProperty("value","Added answer");
    expect(screen.getByRole<HTMLButtonElement>("button",{name:"Add missing answers (0)"}).disabled).toBe(true);
    expect(query.eq).toHaveBeenCalledWith("revision_number",3);
  } finally { from.mockReset(); }
});
