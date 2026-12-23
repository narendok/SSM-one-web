/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route as Dispatch } from "@/routes/_authenticated/production.dispatch";
import { Route as Ppap } from "@/routes/_authenticated/production.ppap";
import { productionCustomerOptions, productionCustomerLabel } from "./production-customers";
import type { ComponentType, ReactNode } from "react";

const state = vi.hoisted(() => ({
  unitId: "wrong",
  check: vi.fn(),
  submit: vi.fn(),
  permissions: ["production.view"],
  selects: [] as string[],
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "user" },
    role: "employee",
    permissions: state.permissions,
    employeeStatus: "active",
    loading: false,
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (config: object) => ({ ...config, useSearch: () => ({}) }),
  Link: ({ children, to, search, "aria-label": label }: { children: ReactNode; to:string; search:Record<string,string>; "aria-label"?:string }) =>
    <a aria-label={label} href={to + "?" + new URLSearchParams(search)}>{children}</a>,
}));
vi.mock("@/lib/production.functions", () => ({
  createPhase7Dispatch: state.submit,
  createPhase7PpapPackage: vi.fn(),
  decidePhase7PpapPackage: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => state.check() ?? { data: [{ unit_id: "unit", decision: "READY" }] },
    from: (table: string) => ({
      select(fields: string) {
        state.selects.push(fields);
        return this;
      },
      eq() {
        return this;
      },
      order() {
        return this;
      },
      range(start: number) {
        if (table === "production_dispatches") return { count: 1, data: this.data };
        if (table === "production_units")
          return {
            count: 2,
            data:
              start === 0
                ? [{ id: "blocked", serial_number: "SN-000", release: { status: "PENDING" } }]
                : this.data,
          };
        return { count: 2, data: [{ ...customer, id: String(start) }] };
      },
      data:
        table === "production_dispatches"
          ? [
              {
                id: "dispatch",
                customer,
                dispatch_number: "D-1",
                status: "DISPATCHED",
                customer_id: null,
                tracking_reference: null,
                unit_count: [{count:1}],
                units: [
                  {
                    production_unit_id: state.unitId,
                    unit: { serial_number: "SN-123" },
                  },
                ],
              },
            ]
          : table === "production_units"
            ? [{ id: "unit", serial_number: "SN-123", release: { status: "RELEASED" } }]
            : [{ id: "pkg", customer, package_number: "PPAP-1", status: "SUBMITTED" }],
    }),
  },
}));
const customer = {
  id: "customer",
  legal_name: "Acme Ltd",
  display_name: " ",
  customer_code: "C-1",
};
afterEach(() => {
  cleanup();
  state.permissions = ["production.view"];
  state.selects = [];
});
function page(route: unknown) {
  const Page = (route as { component: ComponentType }).component;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
}
it("uses stable customer fields on dispatched serials and gates the service shortcut", async () => {
  page(Dispatch);
  expect(await screen.findByText("SN-123")).toBeTruthy();
  expect(screen.getByText("Acme Ltd · C-1")).toBeTruthy();
  expect(screen.queryByText("Register complaint")).toBeNull();
  expect(screen.queryByRole("link", { name: "Register complaint for SN-123" })).toBeNull();
  expect(state.selects[0]).toContain("customers(id,legal_name,display_name,customer_code)");
  cleanup();
  state.permissions.push("customer_service.view", "customer_service.edit");
  page(Dispatch);
  expect(await screen.findByText("Register complaint")).toBeTruthy();
  const actor = userEvent.setup();
  const search = screen.getByRole("searchbox", {name:"Search production dispatches"});
  await actor.type(search,"missing");
  expect(screen.getByText("No matching dispatches.")).toBeTruthy();
  await actor.clear(search);
  await actor.type(search,"sn-123");
  expect(screen.getByRole("link", {name:"Register complaint for SN-123"}).getAttribute("href"))
    .toBe("/customer-service?dispatch=dispatch&unit=" + state.unitId);
});
it("keeps PPAP decisions separate from package creation", async () => {
  state.permissions.push("production.edit");
  page(Ppap);
  expect(await screen.findByText("Acme Ltd · C-1")).toBeTruthy();
  expect(state.selects[0]).toContain("customers(id,legal_name,display_name,customer_code)");
  expect(screen.getByText("New PPAP package")).toBeTruthy();
  expect(screen.queryByText("Approve")).toBeNull();
  cleanup();
  state.permissions = ["production.view", "production.approve"];
  page(Ppap);
  expect(await screen.findByText("Approve")).toBeTruthy();
  expect(screen.queryByText("New PPAP package")).toBeNull();
});
it("reads every permitted customer page and distinguishes missing access", async () => {
  const options = productionCustomerOptions("A", true);
  expect(options.queryKey).not.toEqual(productionCustomerOptions("B", true).queryKey);
  expect(productionCustomerOptions(undefined, true).enabled).toBe(false);
  expect((await options.queryFn()).map((row) => row.id)).toEqual(["0", "1"]);
  expect(state.selects).toEqual([
    "id,legal_name,display_name,customer_code",
    "id,legal_name,display_name,customer_code",
  ]);
  expect(productionCustomerLabel(null, "linked")).toBe("Customer unavailable");
  expect(productionCustomerLabel({ ...customer, display_name: "Acme" })).toBe("Acme · C-1");
});
it("holds a mismatched service shortcut until a read-only refresh verifies the shipment", async () => {
  state.permissions.push("production.approve", "customer_service.view", "customer_service.edit");
  state.submit.mockResolvedValueOnce("dispatch");
  const actor = userEvent.setup();
  page(Dispatch);
  await actor.click(await screen.findByRole("button", { name: "Create dispatch" }));
  const form = within(await screen.findByRole("dialog"));
  await actor.click(await form.findByRole("checkbox"));
  await actor.click(form.getByRole("button", { name: "Create dispatch" }));
  expect(await screen.findByText(/shipped units differ/)).toBeTruthy();
  expect(screen.queryByText("Register complaint")).toBeNull();
  expect(screen.queryByRole("link", { name: "Register complaint for SN-123" })).toBeNull();
  state.unitId = "unit";
  await actor.click(screen.getByRole("button", { name: "Refresh dispatch" }));
  expect(await screen.findByText(/shipped units verified/)).toBeTruthy();
  expect(screen.getByText("Register complaint")).toBeTruthy();
  expect(state.submit).toHaveBeenCalledTimes(1);
});

it("stops a selected serial when a retest invalidates its release", async () => {
  state.permissions.push("production.approve");
  state.check.mockResolvedValueOnce({ data: [{ unit_id: "unit", decision: "READY" }] })
    .mockResolvedValueOnce({ data: [{ unit_id: "unit", decision: "REVIEW_RELEASE" }] });
  const actor = userEvent.setup();
  page(Dispatch);
  await actor.click(await screen.findByRole("button", { name: "Create dispatch" }));
  const form = within(await screen.findByRole("dialog"));
  await actor.click(await form.findByRole("checkbox"));
  await actor.click(form.getByText("Refresh eligibility"));
  await form.findByText("Review finished goods release again");
  expect((form.getByRole("button", { name: "Create dispatch" }) as HTMLButtonElement).disabled).toBe(true);
  await actor.click(form.getByText("Remove unavailable units"));
  expect(form.queryByText("Remove unavailable units")).toBeNull();
});

it("distinguishes an unavailable eligibility function from verified evidence", async () => {
  state.permissions.push("production.approve");
  state.check.mockResolvedValueOnce({ error: { code: "PGRST202" } });
  const actor = userEvent.setup();
  page(Dispatch);
  await actor.click(await screen.findByRole("button", { name: "Create dispatch" }));
  expect(await screen.findByText(/Automatic EOL checks unavailable/)).toBeTruthy();
});
