/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Phase9ListPage, type Phase9Config } from "./Phase9ListPage";

const returnFixture = vi.hoisted(() => ({ status: "", disposition: "" }));
const mock = vi.hoisted(() => ({
  stage: "OPEN",
  filter: vi.fn(),
  advance: vi.fn(),
  pages: vi.fn(),
  queue: vi.fn(),
  take: vi.fn(),
  owner: null as string | null,
  claimUnit: "unit-1",
  eligibility: "REVIEW_REQUIRED",
  notes: null as string | null,
  decide: vi.fn(),
  canEdit: true,
  serializedReturn: false,
  eolScope: vi.fn(),
  ship: vi.fn(),
  readShipment: vi.fn(),
  eolApproved: false,
  save: vi.fn(),
  complaintSaved: false,
  savedUnit: "unit-1",
  returnClaim: null as string | null,
  dispatchById: vi.fn(),
  dispatchByNumber: vi.fn(),
  build: vi.fn(),
  shippedUnits: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: { to: string; search: Record<string, string>; children: React.ReactNode }) =>
    <a href={to + "?" + new URLSearchParams(search)}>{children}</a>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "service-reviewer" } }) }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: import("react").ReactNode }) =>
    mock.canEdit ? children : null,
}));
vi.mock("@/lib/phase9.functions", () => ({
  advanceCustomerReturn: vi.fn(async ({ data }) => {
    returnFixture.status = data.step.status;
    returnFixture.disposition = data.step.disposition ?? "";
    return { id: data.returnId, status: data.step.status };
  }),
  recordWarrantyEligibility: mock.decide,
  recordCustomerReturnShipment: mock.ship,
  readCustomerReturnShipment: mock.readShipment,
  savePhase9Record: mock.save,
  takeServiceComplaint: mock.take,
  advanceServiceComplaint: mock.advance,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => table === "production_unit_tests" ? {
      select: () => ({
        eq: (field: string, unit: string) => ({
          ilike: (kindField: string, kind: string) => ({
            gte: (dateField: string, date: string) => {
              mock.eolScope(field, unit, kindField, kind, dateField, date);
              return { order: () => ({ order: () => ({ order: () => ({ limit: () => ({
                maybeSingle: async () => ({ data: { id: "approved-test", result: "PASS", tested_at: "2026-09-27T12:00:00Z", approved_at: mock.eolApproved ? "2026-09-27T13:00:00Z" : null, approved_by: mock.eolApproved ? "qa" : null, measured_data: { customer_return_id: "return" } }, error: null }),
              }) }) }) }) };
            },
          }),
        }),
      }),
    } : table === "production_dispatch_units" ? {
      select: (fields: string) => fields.includes("dispatch:production_dispatches!inner") ? {
        eq() { return this; }, maybeSingle: mock.build,
      } : { eq: mock.shippedUnits },
    } : ({
      select: () => ({
        eq: (field: string, status: string) => ({
          eq: (idField: string, id: string) => ({
            order: () => ({ limit: () => mock.dispatchByNumber(field, status, idField, id) }),
            maybeSingle: async () => {
              mock.dispatchById(field, status, idField, id);
              return {
                data: id === "dispatch-1" ? {
                  id,
                  dispatch_number: "DSP-1",
                  dispatched_at: "2026-09-23T01:00:00Z",
                  customer_id: "customer-1",
                  customer: { id: "customer-1", legal_name: "Fleet Limited", display_name: "Fleet", customer_code: "C-01" },
                  carrier_name: "Example Carrier",
                  tracking_reference: "AWB-001",
                } : null,
                error: null,
              };
            },
          }),
          order: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
        order: () => ({
          order: () => ({
          eq: (field: string, value: string) => mock.filter(table, field, value),
          range(start: number) {
            mock.pages(table, start);
            return { data: this.data.slice(start, start + 1), count: this.data.length, error: null };
          },
          in: (field: string, status: string[]) => ({
            range(start: number) {
              return { data: this.data.slice(start, start + 1), count: this.data.length, error: null };
            },
            data: [
              { id: "a", complaint_code: "CMP-A", status: "OPEN", owner_user_id: null },
              { id: "b", complaint_code: "CMP-B", status: "INVESTIGATING", owner_user_id: "other" },
              { id: "c", complaint_code: "CMP-C", status: "PENDING_CUSTOMER", owner_user_id: "service-reviewer" },
              { id: "d", complaint_code: "CMP-D", status: "CLOSED" },
            ].filter((item) => field === "status" && status.includes(item.status)),
            eq: (key: string, value: string) => mock.queue(field, status, key, value),
            or: (filter: string) => ({
              eq: (key: string, value: string) => mock.queue(field, status, filter, "eq", key, value),
              lt: (key: string, value: string) => mock.queue(field, status, filter, key, value),
            }),
            lt: (key: string, value: string) => mock.queue(field, status, key, value),
            is: (key: string, value: null) => mock.queue(field, status, key, value),
          }),
          data:
            table === "customer_complaints"
              ? [
                  ...(mock.complaintSaved ? [{
                    returns: [{ return_code: "RMA-A", status: "RECEIVED" }, { return_code: "RMA-B", status: "CLOSED" }],
                    claims: [{ claim_code: "WAR-A", eligibility_status: "REVIEW_REQUIRED" }, { claim_code: "WAR-B", eligibility_status: "IN_WARRANTY" }],
                    id: "complaint", complaint_code: "CMP-123", status: mock.stage, updated_at: "2026-09-01T00:00:00Z", owner_user_id: mock.owner, dispatch_id: "dispatch-1",
                    dispatch: { status: "DISPATCHED", dispatch_number: "DSP-1", customer_id: "customer-1", customer: null }, production_unit_id: mock.savedUnit,
                    unit: { serial_number: "SER-1", firmware_reference: "FW-R1" },
                  }] : []),
                  { id: "recorded", production_unit_id: "unit", unit: { serial_number: "SER-04", firmware_reference: "FW-R2" } },
                  { id: "missing", production_unit_id: "unit-2", unit: { serial_number: "SER-05", firmware_reference: null } },
                  { id: "hidden", production_unit_id: "unit-3", unit: null },
                ]
              : table === "customer_returns"
              ? [
                  {
                    id: "return",
                    return_code: "RMA-1",
                    complaint: mock.returnClaim ? { complaint_code: "CMP_44", dispatch_id: "dispatch-44", production_unit_id: "unit-1",
                      dispatch: { status: "DISPATCHED", dispatch_number: "DSP-44", customer_id: "cust",
                        customer: { display_name: "Demo Fleet", customer_code: "C_01" } } } : null,
                    warranty: mock.returnClaim === "claim" ? { claim_code: "WAR_1", eligibility_status: mock.eligibility,
                      production_unit_id: mock.claimUnit, complaint_id: "complaint" } : null,
                    ...(mock.returnClaim ? { warranty_claim_id: mock.returnClaim, complaint_id: "complaint", production_unit_id: "unit-1" } : {}),
                    ...(mock.serializedReturn ? { production_unit_id: "rma-unit", received_date: "2026-09-26" } : {}),
                    status: returnFixture.status,
                    disposition: returnFixture.disposition,
                  },
                ]
              : [
                  {
                    id: "claim",
                    claim_code: "WAR-1",
                    complaint_id: "complaint",
                    production_unit_id: mock.claimUnit,
                    unit: { serial_number: "SER-44", firmware_reference: "FW-R3" },
                    complaint: { complaint_code: "CMP_44", dispatch_id: "dispatch-44", production_unit_id: "unit-1", dispatch: { customer_id: "cust", customer: { display_name: "Demo Fleet", customer_code: "C_01" }, dispatch_number: "DSP-44", dispatched_at: "2026-09-23T01:00:00Z", status: "DISPATCHED" } },
                    eligibility_status: mock.eligibility,
                    eligibility_notes: mock.notes,
                    status: "OPEN",
                  },
                ],
          error: null,
          }),
        }),
      }),
    }),
  },
}));

const config: Phase9Config = {
  eyebrow: "Customer Service",
  title: "Warranty claims",
  description: "Warranty register",
  table: "customer_warranty_claims",
  columns: [
    { key: "claim_code", label: "Claim" },
    { key: "eligibility_status", label: "Eligibility" },
  ],
  inputs: [],
};

afterEach(() => {
  cleanup();
  mock.eligibility = "REVIEW_REQUIRED";
  mock.notes = null;
  mock.canEdit = true;
  mock.serializedReturn = false;
  mock.eolScope.mockClear();
  mock.eolApproved = false;
  mock.stage = "OPEN";
  mock.advance.mockReset();
  mock.owner = null;
  mock.pages.mockClear();
  mock.queue.mockReset();
  mock.take.mockReset();
  mock.build.mockReset().mockResolvedValue({ data: null });
  mock.claimUnit = "unit-1";
  mock.complaintSaved = false;
  mock.savedUnit = "unit-1";
  mock.returnClaim = null;
  mock.ship.mockReset();
  mock.readShipment.mockReset().mockResolvedValue(null);
  mock.decide.mockReset();
});

function renderRegister() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={config} />
    </QueryClientProvider>,
  );
}

it("requires evidence and reads back the recorded decision on the same open claim", async () => {
  mock.build.mockResolvedValue({ data: {
    dispatch_id: "dispatch-44", production_unit_id: "unit-1", dispatch: { status: "DISPATCHED" },
    shipped_eol_id: "eol", shipped_hw_revision: "HW_1", shipped_fw_revision: "FW_2",
  } });
  mock.decide.mockImplementation(async ({ data }) => {
    mock.eligibility = data.eligibility;
    mock.notes = data.notes;
    return { id: data.claimId };
  });
  renderRegister();
  fireEvent.click(await screen.findByRole("button", { name: "Review eligibility" }));
  expect(screen.getByText("SER-44")).toBeTruthy();
  expect(screen.getByText("FW-R3")).toBeTruthy();
  expect(await screen.findByText("HW_1")).toBeTruthy();
  expect(screen.getByText("FW_2")).toBeTruthy();
  expect(screen.getByText("DSP-44")).toBeTruthy();
  expect(screen.getByText("2026-09-23")).toBeTruthy();
  const decision = screen.getByRole("button", { name: "In warranty" }) as HTMLButtonElement;
  expect(decision.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Decision evidence"), {
    target: { value: "Dispatch and coverage verified" },
  });
  fireEvent.click(decision);
  expect(await screen.findByText("IN WARRANTY")).toBeTruthy();
  expect(screen.getByText("Dispatch and coverage verified")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review eligibility" })).toBeNull();
  expect(mock.decide).toHaveBeenCalledWith({
    data: { claimId: "claim", eligibility: "IN_WARRANTY", notes: "Dispatch and coverage verified" },
  });
});

it("keeps the register readable for staff without edit permission", async () => {
  mock.canEdit = false;
  renderRegister();
  expect(await screen.findByText("WAR-1")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review eligibility" })).toBeNull();
});

it("records receipt, starts analysis and requires disposition before closing a return", async () => {
  returnFixture.status = "EXPECTED";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage
        config={{
          ...config,
          table: "customer_returns",
          columns: [
            { key: "return_code", label: "Return" },
            { key: "status", label: "Status" },
          ],
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Update return" }));
  const receipt = screen.getByRole("button", { name: "Record receipt" }) as HTMLButtonElement;
  expect(receipt.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Received date"), { target: { value: "2026-09-26" } });
  fireEvent.click(receipt);
  expect(await screen.findByText("RECEIVED")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Update return" }));
  fireEvent.click(screen.getByRole("button", { name: "Start analysis" }));
  expect(await screen.findByText("ANALYSIS")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Update return" }));
  const close = screen.getByRole("button", { name: "Close return" }) as HTMLButtonElement;
  expect(close.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Disposition"), {
    target: { value: "Returned to supplier after inspection" },
  });
  fireEvent.click(close);
  expect(await screen.findByText("CLOSED")).toBeTruthy();
  expect(screen.getByText("Returned to supplier after inspection")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Update return" })).toBeNull();
});

it("registers a complaint from verified dispatch and reads back its reference", async () => {
  mock.save.mockImplementationOnce(async () => {
    mock.complaintSaved = true;
    mock.savedUnit = "unit-0";
    return { id: "complaint" };
  });
  const units = {
    data: [{
      production_unit_id: "unit-1",
      unit: {
        serial_number: "SER-1",
        firmware_reference: "FW-R1",
        work_order: { work_order_number: "WO-1", product_name: "Tracker", product_variant: "LTE" },
      },
    }],
    error: null,
  };
  const page = (data: unknown[]) => ({ order: () => ({
    range: () => ({ data, count: data.length, error: null }),
  }) });
  const rows = units.data.map(unit => ({ ...unit, id: "line-2", shipped_eol_id: "approved", shipped_fw_revision: "FW-at-dispatch", shipped_hw_revision: "HW-2" }));
  const range = vi.fn((start: number) => ({
    count: 2, error: null,
    data: start === 0 ? [{ id: "line-1", production_unit_id: "unit-0", unit: { serial_number: "SER-0" } }] : rows,
  }));
  mock.shippedUnits.mockReturnValue({ order: () => ({ range }) });
  const close = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const serviceKey = ["department_dashboard","service","agent"];
  client.setQueryData(serviceKey,{open:0});
  const view = (dispatchHandoffId?: string, dispatchUnitId?: string) => (
    <QueryClientProvider client={client}>
      <Phase9ListPage
        config={{
          ...config,
          table: "customer_complaints",
          columns: [{ key: "shipped_serial", label: "Shipped serial" }, { key: "dispatch_customer", label: "Dispatch customer" }],
          inputs: [
            { key: "dispatch_id", label: "Dispatch (optional)" },
            { key: "production_unit_id", label: "Shipped unit" },
          ],
        }}
        dispatchHandoffId={dispatchHandoffId}
        dispatchUnitId={dispatchUnitId}
        onDispatchHandoffClosed={close}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view("dispatch-1", "wrong-unit"));
  expect(await screen.findByText(/This unit could not be verified/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  rerender(view("dispatch-1", "unit-1"));
  expect(await screen.findByText("WO-1")).toBeTruthy();
  expect(screen.getByText("SER-1", { selector: "dd" })).toBeTruthy();
  rerender(view("dispatch-1"));
  expect(await screen.findByText("DSP-1")).toBeTruthy();
  expect(mock.dispatchById).toHaveBeenCalledWith("status", "DISPATCHED", "id", "dispatch-1");
  expect(screen.getByText("Fleet · C-01")).toBeTruthy();
  expect(screen.getByText("AWB-001")).toBeTruthy();
  expect(screen.getByText("2026-09-23")).toBeTruthy();
  const unit = screen.getByRole("combobox", { name: "Shipped unit" });
  await waitFor(() => expect(unit.hasAttribute("disabled")).toBe(false));
  expect(mock.shippedUnits).toHaveBeenCalledWith("dispatch_id", "dispatch-1");
  expect(range).toHaveBeenCalledWith(1, 250);
  const lookup = vi.fn().mockReturnValueOnce(page([])).mockReturnValueOnce(page(rows));
  mock.shippedUnits.mockReturnValueOnce({ eq: lookup }).mockReturnValueOnce({ eq: lookup });
  const serial = screen.getByLabelText("Shipped serial search");
  fireEvent.change(serial, { target: { value: "OTHER" } });
  expect(unit.hasAttribute("disabled")).toBe(true);
  fireEvent.keyDown(serial, { key: "Enter" });
  await screen.findByText(/No accessible unit on this dispatch/);
  expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  expect(mock.save).not.toHaveBeenCalled();
  fireEvent.change(serial, { target: { value: " SER-1 " } });
  fireEvent.click(screen.getByRole("button", { name: "Find unit" }));
  await screen.findByText(/Select the matching unit below/);
  expect(lookup).toHaveBeenLastCalledWith("unit.serial_number", "SER-1");
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(unit, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "SER-1" }));
  } finally {
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
  }
  expect(screen.getByText("FW-at-dispatch")).toBeTruthy();
  expect(screen.getByText("HW-2")).toBeTruthy();
  expect(screen.getByText("WO-1")).toBeTruthy();
  expect(screen.getByText("Tracker")).toBeTruthy();
  expect(screen.getByText("LTE")).toBeTruthy();
  expect(screen.getByText("FW-R1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mock.save).toHaveBeenCalledWith({
    data: { table: "customer_complaints", payload: { dispatch_id: "dispatch-1", production_unit_id: "unit-1" } },
  }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(client.getQueryState(serviceKey)?.isInvalidated).toBe(true);
  rerender(view());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await screen.findByText("Customer unavailable")).toBeTruthy();
  expect(screen.queryByText("Fleet · C-01")).toBeNull();
  expect(await screen.findByText(/different dispatch or unit/)).toBeTruthy();
  expect(screen.queryByText("Complaint CMP-123 registered.")).toBeNull();
  mock.savedUnit = "unit-1";
  fireEvent.click(screen.getByRole("button", {name:"Refresh complaint"}));
  expect(await screen.findByText("Complaint CMP-123 registered.")).toBeTruthy();
  expect(mock.save).toHaveBeenCalledTimes(1);
  expect(screen.getByText("SER-1", { selector: "td" })).toBeTruthy();
  expect(mock.pages).toHaveBeenCalledWith("customer_complaints", 3);
});

it("requires explicit unlinking before saving when the completed dispatch is unavailable", async () => {
  mock.save.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage
        config={{
          ...config,
          table: "customer_complaints",
          columns: [],
          inputs: [{ key: "title", label: "Complaint title", required: true }, { key: "dispatch_id", label: "Dispatch" }],
        }}
        dispatchHandoffId="unavailable-dispatch"
      />
    </QueryClientProvider>,
  );
  expect((await screen.findByRole("alert")).textContent).toContain("This dispatch is unavailable");
  fireEvent.change(screen.getByRole("textbox", { name: /^Complaint title/ }), { target: { value: "Connector fault" } });
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(save);
  expect(mock.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Clear dispatch and serial" }));
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  await waitFor(() => expect(mock.save).toHaveBeenCalledWith({
    data: { table: "customer_complaints", payload: { title: "Connector fault" } },
  }));
});

it("looks up an older dispatch by its exact number from Service Desk", async () => {
  mock.dispatchByNumber.mockResolvedValue({ data: [], error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={{
        ...config,
        table: "customer_complaints",
        columns: [],
        createLabel: "Register complaint",
        inputs: [{ key: "dispatch_id", label: "Dispatch" }],
      }} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Register complaint" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Dispatch number search" }), {
    target: { value: " DSP-OLDER " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Find dispatch" }));
  expect(await screen.findByText("No accessible completed dispatch matches that number.")).toBeTruthy();
  expect(mock.dispatchByNumber).toHaveBeenCalledWith("status", "DISPATCHED", "dispatch_number", "DSP-OLDER");
});

it("shows the saved unit firmware reference and distinguishes missing and inaccessible evidence", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={{ ...config, table: "customer_complaints", columns: [
        { key: "shipped_serial", label: "Shipped serial" },
        { key: "firmware_reference", label: "Firmware reference" },
      ] }} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("SER-04")).toBeTruthy();
  expect(screen.getByText("FW-R2")).toBeTruthy();
  expect(screen.getByText("Not recorded")).toBeTruthy();
  expect(screen.getAllByText("Unavailable")).toHaveLength(2);
});

it("shows same-unit EOL results separately from approval", async () => {
  returnFixture.status = "ANALYSIS";
  mock.serializedReturn = true;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={{ ...config, table: "customer_returns",
        columns: [{ key: "return_code", label: "Return" }] }} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Update return" }));
  expect(await screen.findByText("PASS · 2026-09-27 UTC · Approval pending")).toBeTruthy();
  expect(mock.eolScope).toHaveBeenCalledWith("production_unit_id", "rma-unit", "test_type", "EOL", "tested_at", "2026-09-26");
  expect((screen.getByRole("button", { name: "Record return shipment" }) as HTMLButtonElement).disabled).toBe(true);
});

it("submits the approved EOL test and tracking for a repaired shipment", async () => {
  returnFixture.status = "ANALYSIS";
  mock.serializedReturn = true;
  mock.eolApproved = true;
  mock.ship.mockImplementation(async () => {
    mock.readShipment.mockResolvedValue({ tracking_reference: "RMA-TRACK", shipped_at: "2026-09-28T12:00:00Z", repair_completed_at: "2026-09-26T12:00:00Z" });
    return { id: "return" };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={{ ...config, table: "customer_returns",
        columns: [{ key: "return_code", label: "Return" }] }} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Update return" }));
  await screen.findByText("PASS · 2026-09-27 UTC · Approval recorded");
  fireEvent.change(screen.getByLabelText("Repair completed (local time)"), { target: { value: "2026-09-26T12:00" } });
  fireEvent.change(screen.getByLabelText("Tracking reference"), { target: { value: "RMA-TRACK" } });
  fireEvent.click(screen.getByRole("button", { name: "Record return shipment" }));
  await waitFor(() => expect(mock.ship).toHaveBeenCalledWith({ data: {
    returnId: "return", eolTestId: "approved-test",
    repairCompletedAt: new Date("2026-09-26T12:00").toISOString(), tracking: "RMA-TRACK",
  } }));
  expect(await screen.findByText("2026-09-28")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Record return shipment" })).toBeNull();
});

it.each([true, false])("previews claim-linked return evidence before saving (unit matches %s)", async (matches) => {
  mock.complaintSaved = true;
  mock.claimUnit = matches ? "unit-1" : "different-unit";
  mock.returnClaim = "other";
  mock.save.mockReset().mockResolvedValue({ id: "return" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage
        config={{
          ...config,
          table: "customer_returns",
          createLabel: "Register return",
          inputs: [
            { key: "complaint_id", label: "Complaint" },
            { key: "warranty_claim_id", label: "Claim source" },
          ],
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Register return" }));
  const claim = await screen.findByRole("combobox", { name: "Claim source" });
  await waitFor(() => expect(claim.hasAttribute("disabled")).toBe(false));
  const previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(claim, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "WAR-1" }));
  } finally {
    HTMLElement.prototype.scrollIntoView = previous;
  }
  await screen.findByText("DSP-1");
  expect(screen.getByText("Customer unavailable")).toBeTruthy();
  expect(screen.getByText("SER-1")).toBeTruthy();
  if (matches) expect(screen.getByText("Warranty review · REVIEW REQUIRED")).toBeTruthy();
  const save = screen.getByRole("button", { name: "Save" });
  if (!matches) {
    expect(screen.getByText(/identify different units/)).toBeTruthy();
    expect(save.hasAttribute("disabled")).toBe(true);
    return;
  }
  fireEvent.click(save);
  await waitFor(() =>
    expect(mock.save).toHaveBeenCalledWith({
      data: {
        table: "customer_returns",
        payload: { complaint_id: "complaint", warranty_claim_id: "claim" },
      },
    }),
  );
  expect(await screen.findByText(/different source links/)).toBeTruthy();
  expect(screen.queryByText("Return RMA-1 registered.")).toBeNull();
  mock.returnClaim = "claim";
  fireEvent.click(screen.getByRole("button", {name:"Refresh return"}));
  expect(await screen.findByText("Return RMA-1 registered.")).toBeTruthy();
  expect(mock.save).toHaveBeenCalledTimes(1);
});

it.each([true, false])("refreshes the actual complaint owner after assignment (won %s)", async (won) => {
  mock.complaintSaved = true;
  mock.take.mockImplementation(async () => {
    mock.owner = won ? "service-reviewer" : "other";
    if (!won) throw new Error("Already assigned");
    return { id: "complaint", owner_user_id: mock.owner };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Phase9ListPage
        config={{
          ...config,
          table: "customer_complaints",
          columns: [{ key: "complaint_code", label: "Complaint" }],
        }}
      />
    </QueryClientProvider>,
  );
  const label = "Assign CMP-123 to me";
  fireEvent.click(await screen.findByRole("button", { name: label }));
  await screen.findByText(won ? "Assigned to me" : "Assigned");
  expect(mock.take).toHaveBeenCalledWith({ data: { complaintId: "complaint" } });
  expect(screen.queryByRole("button", { name: label })).toBeNull();
});

it("filters open complaints by authenticated owner or an unassigned owner on the server", async () => {
  mock.queue.mockReturnValue({ range: () => ({data: [], count: 0, error: null}) });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Phase9ListPage config={{ ...config, table: "customer_complaints" }} />
    </QueryClientProvider>,
  );
  const today = new Date().toISOString().slice(0,10);
  fireEvent.click(screen.getByRole("button", {name:"Response due today"}));
  await waitFor(() => expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"],
    'customer_visible_update.is.null,customer_visible_update.eq.""', "eq", "response_due_date", today));
  fireEvent.click(screen.getByRole("button", {name:"Closure due today"}));
  await waitFor(() => expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"], "closure_due_date", today));
  fireEvent.click(screen.getByRole("button", {name:"Response overdue"}));
  await waitFor(() => expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"],
    'customer_visible_update.is.null,customer_visible_update.eq.""', "response_due_date", new Date().toISOString().slice(0,10)));
  expect(screen.getByText(/no customer update recorded/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", {name:"Closure overdue"}));
  await waitFor(() => expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"], "closure_due_date", new Date().toISOString().slice(0,10)));
  expect(screen.getByText(/Records without a closure date/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "My open" }));
  await waitFor(() =>
    expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"], "owner_user_id", "service-reviewer"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Unassigned open" }));
  await waitFor(() =>
    expect(mock.queue).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"], "owner_user_id", null),
  );
  await screen.findByText("No records yet.");
});

it("reviews an owned complaint through investigation, customer wait, resume and closure", async () => {
  mock.owner = "service-reviewer";
  mock.complaintSaved = true;
  mock.advance.mockImplementation(async ({ data }) => {
    mock.stage = data.next;
    return { status: mock.stage };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Phase9ListPage config={{ ...config, table: "customer_complaints", columns: [{ key: "status", label: "Status" }] }} />
    </QueryClientProvider>,
  );
  for (const [name, stage, note] of [
    ["Start investigation", "INVESTIGATING", ""],
    ["Mark waiting for customer", "PENDING_CUSTOMER", "Confirm unit"],
    ["Resume investigation", "INVESTIGATING", ""],
    ["Approve closure", "CLOSED", "Repaired and delivered"],
  ]) {
    fireEvent.click(await screen.findByRole("button", { name: "Review ticket" }));
    const action = await screen.findByRole("button", { name });
    if (note) {
      expect(action.hasAttribute("disabled")).toBe(true);
      fireEvent.change(screen.getByLabelText("Customer-visible update, question or resolution"), {
        target: { value: note },
      });
    }
    fireEvent.click(action);
    await screen.findByText(stage.replaceAll("_", " "));
    expect(mock.advance).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ complaintId: "complaint", next: stage, customerUpdate: note }),
    });
  }
  expect(screen.queryByRole("button", { name: "Review ticket" })).toBeNull();
});

it("opens the dashboard queue across owners and requests a URL change for My open", async () => {
  const change = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Phase9ListPage
        queue="active"
        onQueueChange={change}
        config={{
          ...config,
          table: "customer_complaints",
          columns: [{ key: "complaint_code", label: "Complaint" }],
        }}
      />
    </QueryClientProvider>,
  );
  await screen.findByText("CMP-A");
  expect(screen.getByText("CMP-B")).toBeTruthy();
  expect(screen.getByText("CMP-C")).toBeTruthy();
  expect(screen.queryByText("CMP-D")).toBeNull();
  expect(screen.getByRole("button", { name: "All open" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "My open" }));
  expect(change).toHaveBeenCalledWith("mine");
});

it("confirms a warranty claim only after reading back the original complaint unit", async () => {
  mock.complaintSaved = true;
  mock.claimUnit = "other";
  mock.save.mockReset().mockResolvedValue({ id: "claim" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Phase9ListPage config={{ ...config, createLabel: "Register warranty", inputs: [
        { key: "complaint_id", label: "Complaint" },
      ] }} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Register warranty" }));
  const source = await screen.findByRole("combobox", { name: "Complaint" });
  await waitFor(() => expect(source.hasAttribute("disabled")).toBe(false));
  const previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(source, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /CMP-123/ }));
  } finally {
    HTMLElement.prototype.scrollIntoView = previous;
  }
  await screen.findByText("SER-1");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/different source links/)).toBeTruthy();
  mock.claimUnit = "unit-1";
  fireEvent.click(screen.getByRole("button", { name: "Refresh warranty claim" }));
  expect(await screen.findByText("Warranty claim WAR-1 registered.")).toBeTruthy();
  expect(mock.save).toHaveBeenCalledTimes(1);
});

it.each(["wrong serial", "wrong shipment", "legacy"])("does not invent as-built evidence for %s", async scenario => {
  mock.build.mockResolvedValue({ data: {
    dispatch_id: scenario === "wrong shipment" ? "other" : "dispatch-44",
    production_unit_id: scenario === "wrong serial" ? "other" : "unit-1",
    dispatch: { status: "DISPATCHED" }, shipped_eol_id: scenario === "legacy" ? null : "test",
    shipped_fw_revision: "Unverified",
  } });
  renderRegister();
  fireEvent.click(await screen.findByRole("button", { name: "Review eligibility" }));
  await screen.findByText(scenario === "legacy" ? /No EOL snapshot/ : /Shipment unavailable/);
  expect(screen.queryByText("Unverified")).toBeNull();
  expect(screen.getByText("FW-R3")).toBeTruthy();
});

it("records dispatch-based terms only after explicit policy confirmation", async () => {
  mock.build.mockResolvedValue({ data: { dispatch_id: "dispatch-44", production_unit_id: "unit-1",
    unit: { serial_number: "SER-44" }, dispatch: { status: "DISPATCHED", dispatch_number: "DSP-44", dispatched_at: "2026-09-23T01:00:00Z" } } });
  mock.decide.mockResolvedValue({ id: "claim" });
  renderRegister();
  fireEvent.click(await screen.findByRole("button", { name: "Review eligibility" }));
  fireEvent.click(await screen.findByLabelText(/Calculate from dispatch/));
  fireEvent.change(screen.getByLabelText("Decision evidence"), { target: { value: "Verified" } });
  fireEvent.change(screen.getByLabelText("Warranty duration"), { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Coverage end rule"), { target: { value: "before" } });
  expect(screen.getByText(/Last covered UTC day · 2027-09-22/)).toBeTruthy();
  const decision = screen.getByRole("button", { name: "In warranty" }) as HTMLButtonElement;
  expect(decision.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Warranty policy reference"), { target: { value: "WP-R2" } });
  fireEvent.click(decision);
  await waitFor(() => expect(mock.decide).toHaveBeenCalledWith({ data: {
    claimId: "claim", eligibility: "IN_WARRANTY",
    notes: expect.stringContaining("Policy WP-R2 · DSP-44 · SER-44\nDispatch UTC 2026-09-23 + 12 months (before term date). Last covered UTC day 2027-09-22"),
  } }));
});

it.each(["serial", "number", "date", "missing unit"])("keeps manual review available for a shipment mismatch: %s", async mismatch => {
  mock.build.mockResolvedValue({ data: {
    dispatch_id: "dispatch-44", production_unit_id: "unit-1",
    unit: mismatch === "missing unit" ? null : { serial_number: mismatch === "serial" ? "SER-45" : "SER-44" },
    dispatch: { status: "DISPATCHED", dispatch_number: mismatch === "number" ? "DSP-45" : "DSP-44",
      dispatched_at: mismatch === "date" ? "2026-09-24T01:00:00Z" : "2026-09-23T01:00:00Z" },
  } });
  renderRegister();
  fireEvent.click(await screen.findByRole("button", { name: "Review eligibility" }));
  await screen.findByText(/could not be verified together/);
  expect(screen.queryByLabelText(/Calculate from dispatch/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Decision evidence"), { target: { value: "Checked signed contract" } });
  expect(screen.getByRole("button", { name: "In warranty" }).hasAttribute("disabled")).toBe(false);
});

it.each(["matched", "unavailable", "different unit"])("shows linked RMA warranty evidence: %s", async scenario => {
  mock.returnClaim = scenario === "unavailable" ? "hidden" : "claim";
  mock.claimUnit = scenario === "different unit" ? "other" : "unit-1";
  mock.eligibility = "IN_WARRANTY";
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table: "customer_returns", columns: [
      { key: "claim_code", label: "Claim" }, { key: "warranty_review", label: "Review" },
    ] }} />
  </QueryClientProvider>);
  if (scenario === "unavailable") expect(await screen.findAllByText("Unavailable")).toHaveLength(2);
  else {
    await screen.findByText("WAR_1");
    expect(screen.getByText(scenario === "matched" ? "IN WARRANTY" : "Check claim links")).toBeTruthy();
  }
  if (scenario !== "matched") expect(screen.queryByText("IN WARRANTY")).toBeNull();
});

it("links only pending warranty and return work from the complaint", async () => {
  mock.complaintSaved = true;
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table: "customer_complaints" }} />
  </QueryClientProvider>);
  expect((await screen.findByRole("link", {name:"Review warranty · WAR-A"})).getAttribute("href"))
    .toBe("/customer-service/warranty?complaint=complaint");
  expect(screen.getByRole("link", {name:"Open returns · RMA-A"}).getAttribute("href"))
    .toBe("/customer-service/returns?complaint=complaint");
});

it.each(["customer_warranty_claims", "customer_returns"] as const)("scopes %s to the source complaint", async table => {
  mock.filter.mockReturnValue({ range: () => ({ data: [], count: 0, error: null }) });
  const clear = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table }} complaintFilter="ticket" clearComplaintFilter={clear} />
  </QueryClientProvider>);
  await screen.findByText("No records yet.");
  expect(mock.filter).toHaveBeenCalledWith(table, "complaint_id", "ticket");
  fireEvent.click(screen.getByRole("button", { name: "Show all records" }));
  expect(clear).toHaveBeenCalledOnce();
});

it.each(["customer_returns", "customer_warranty_claims"] as const)("keeps the complaint pinned during %s registration and verifies saved links", async table => {
  let saved = false;
  mock.filter.mockImplementation((source, field, value) => ({
    range: () => {
      const data = source === "customer_complaints" ? [
        { id: "ticket", complaint_code: "CMP-5", status: "OPEN", production_unit_id: "unit", unit: {serial_number: "SN-5"} },
      ] : saved && source === table ? [
        { id: "new", complaint_id: "ticket", production_unit_id: "unit", warranty_claim_id: null, claim_code: "WAR-5", return_code: "RMA-5" },
      ] : [];
      return {data, count: data.length, error: null};
    },
  }));
  mock.save.mockReset().mockImplementation(async () => { saved = true; return {id:"new"}; });
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table, createLabel:"Register", inputs: [
      {key:"complaint_id", label:"Complaint"},
      {key:table === "customer_returns" ? "return_reason" : "claim_summary", label:"Reason", required:true},
    ] }} complaintFilter="ticket" />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", {name:"Register"}));
  await screen.findByText("SN-5");
  expect(mock.filter).toHaveBeenCalledWith("customer_complaints", "id", "ticket");
  expect(screen.getByRole("combobox", {name:"Complaint"}).hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText(/Reason/), {target:{value:"Fault"}});
  fireEvent.click(screen.getByRole("button", {name:"Save"}));
  await screen.findByText(/(RMA-5|WAR-5) registered/);
  expect(mock.save).toHaveBeenCalledWith({data:{table, payload:expect.objectContaining({complaint_id:"ticket"})}});
});

it.each(["closed", "inaccessible"])("prevents detached follow-up for a %s complaint", async scenario => {
  mock.filter.mockImplementation(source => {
    const data = source === "customer_complaints" && scenario === "closed"
      ? [{id:"ticket", status:"CLOSED", complaint_code:"CMP-5"}] : [];
    return {range: () => ({data, count:data.length, error:null})};
  });
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, createLabel:"Register", inputs:[{key:"complaint_id",label:"Complaint"}] }} complaintFilter="ticket" />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", {name:"Register"}));
  await screen.findByText(/complaint is closed|complaint could not be verified/);
  expect(screen.queryByText("Clear complaint and claim")).toBeNull();
  expect(screen.getByRole("button", {name:"Save"}).hasAttribute("disabled")).toBe(true);
});

it("saves a progress update without asking the customer to act or closing the ticket", async () => {
  mock.owner = "service-reviewer";
  mock.complaintSaved = true;
  mock.stage = "INVESTIGATING";
  mock.advance.mockResolvedValue({status:"INVESTIGATING"});
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{...config,table:"customer_complaints"}} />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button",{name:"Review ticket"}));
  const save = screen.getByRole("button",{name:/Save customer update/});
  expect(save.hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText(/Customer-visible update/), {target:{value:"  Testing in progress  "}});
  fireEvent.click(save);
  await waitFor(() => expect(mock.advance).toHaveBeenLastCalledWith({data:expect.objectContaining({
    previous:"INVESTIGATING", next:"INVESTIGATING", customerUpdate:"Testing in progress",
  })}));
});

it.each(["customer_warranty_claims", "customer_returns"] as const)("links the matching shipment from %s", async table => {
  mock.returnClaim = "claim";
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table, columns: [
      { key: "complaint_code", label: "Complaint" }, { key: "dispatch_number", label: "Dispatch" }, { key: "dispatch_customer", label: "Dispatch customer" },
    ] }} />
  </QueryClientProvider>);
  expect((await screen.findByRole("link", { name: "DSP-44" })).getAttribute("href")).toBe("/production/dispatch?shipment=dispatch-44");
  expect(screen.getByRole("link", {name: "CMP_44"}).getAttribute("href")).toBe("/customer-service/complaints?complaint=complaint");
  expect(screen.getByText("Demo Fleet · C_01")).toBeTruthy();
});

it.each(["customer_warranty_claims", "customer_returns"] as const)("withholds shipment details for a different unit on %s", async table => {
  mock.claimUnit = "other";
  mock.returnClaim = "claim";
  mock.serializedReturn = true;
  render(<QueryClientProvider client={new QueryClient()}>
    <Phase9ListPage config={{ ...config, table, columns: [
      { key: "complaint_code", label: "Complaint" }, { key: "dispatch_number", label: "Dispatch" }, { key: "dispatch_customer", label: "Dispatch customer" },
    ] }} />
  </QueryClientProvider>);
  expect(await screen.findByText("Check unit links")).toBeTruthy();
  expect(screen.queryByText("DSP-44")).toBeNull();
  expect(screen.queryByText("Demo Fleet · C_01")).toBeNull();
});

it("scopes the complaint register and creation link to the dispatch across queue changes", async () => {
  const clear = vi.fn();
  const byStatus = vi.fn().mockReturnValue({ range: () => ({ data: [], count: 0, error: null }) });
  mock.filter.mockReturnValue({
    range: () => ({ data: [{ id: "ticket", complaint_code: "CMP-FLEET" }], count: 1, error: null }),
    in: byStatus,
  });
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = (shipment: string) => <QueryClientProvider client={client}>
    <Phase9ListPage config={{ ...config, table: "customer_complaints", columns: [{key: "complaint_code", label: "Code"}] }}
      shipmentFilter={shipment} clearShipmentFilter={clear} />
  </QueryClientProvider>;
  const { rerender } = render(view("shipment-a"));
  await screen.findByText("CMP-FLEET");
  expect(mock.filter).toHaveBeenCalledWith("customer_complaints", "dispatch_id", "shipment-a");
  expect(screen.getByRole("link", {name: /Register complaint for this dispatch/}).getAttribute("href"))
    .toBe("/customer-service?dispatch=shipment-a");
  fireEvent.click(screen.getByRole("button", {name:"All open"}));
  await waitFor(() => expect(byStatus).toHaveBeenCalledWith("status", ["OPEN", "INVESTIGATING", "PENDING_CUSTOMER"]));
  await waitFor(() => expect(screen.queryByText("CMP-FLEET")).toBeNull());
  expect(await screen.findByText("No accessible complaints match this dispatch and queue.")).toBeTruthy();
  rerender(view("shipment-b"));
  await waitFor(() => expect(mock.filter).toHaveBeenCalledWith("customer_complaints", "dispatch_id", "shipment-b"));
  fireEvent.click(screen.getByRole("button", {name:"Clear dispatch filter"}));
  expect(clear).toHaveBeenCalledOnce();
});

it("opens only the linked ticket, including closed complaints, and never falls back to the full queue", async () => {
  const clear = vi.fn();
  mock.filter.mockImplementation((_table, _field, id) => ({
    range: () => id === "available"
      ? { data: [{id, complaint_code: "CMP_123", status: "CLOSED"}], count: 1, error: null }
      : { data: [], count: 0, error: null },
  }));
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const view = (id: string) => <QueryClientProvider client={client}>
    <Phase9ListPage config={{ ...config, table: "customer_complaints", columns: [{key: "complaint_code", label: "Code"}] }}
      queue="mine" complaintFilter={id} clearComplaintFilter={clear} />
  </QueryClientProvider>;
  const { rerender } = render(view("available"));
  await screen.findByText("CMP_123");
  expect(mock.filter).toHaveBeenCalledWith("customer_complaints", "id", "available");
  expect(screen.queryByRole("group", {name: "Complaint queue"})).toBeNull();
  expect(screen.queryByRole("button", {name: "New record"})).toBeNull();
  rerender(view("hidden"));
  await screen.findByText("The selected complaint is unavailable.");
  expect(screen.queryByText("CMP_123")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all records" }));
  expect(clear).toHaveBeenCalledOnce();
});

it("isolates unit history within a dispatch, including closed complaints, and keeps both IDs for creation", async () => {
  const clear = vi.fn();
  const byStatus = vi.fn().mockReturnValue({range: () => ({data:[], count:0, error:null})});
  const byUnit = vi.fn((_column:string, unit:string) => ({
    range: () => ({ data:[{id:unit,complaint_code:"CMP-"+unit,status:"CLOSED"}],count:1,error:null }),
    in: byStatus,
  }));
  mock.filter.mockReturnValue({eq:byUnit});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const view = (unit:string) => <QueryClientProvider client={client}>
    <Phase9ListPage config={{...config,table:"customer_complaints",columns:[{key:"complaint_code",label:"Code"}]}}
      shipmentFilter="shipment-a" unitFilter={unit} clearUnitFilter={clear} />
  </QueryClientProvider>;
  const {rerender} = render(view("u1"));
  expect(await screen.findByText("CMP-u1")).toBeTruthy();
  expect(mock.filter).toHaveBeenCalledWith("customer_complaints","dispatch_id","shipment-a");
  expect(byUnit).toHaveBeenCalledWith("production_unit_id","u1");
  rerender(view("u2"));
  expect(await screen.findByText("CMP-u2")).toBeTruthy();
  expect(screen.queryByText("CMP-u1")).toBeNull();
  expect(screen.getByRole("link",{name:"Register complaint for this unit"}).getAttribute("href"))
    .toBe("/customer-service?dispatch=shipment-a&unit=u2");
  fireEvent.click(screen.getByRole("button",{name:"All open"}));
  expect(await screen.findByText("No accessible complaints match this unit, dispatch and queue.")).toBeTruthy();
  expect(byUnit).toHaveBeenLastCalledWith("production_unit_id","u2");
  fireEvent.click(screen.getByRole("button",{name:"Show all units on dispatch"}));
  expect(clear).toHaveBeenCalledOnce();
});
