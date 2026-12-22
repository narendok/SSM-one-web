/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route as Dispatch } from "@/routes/_authenticated/production.dispatch";
import { Route as Ppap } from "@/routes/_authenticated/production.ppap";
import { productionCustomerOptions, productionCustomerLabel } from "./production-customers";
import type { ComponentType, ReactNode } from "react";

const state = vi.hoisted(() => ({ permissions: ["production.view"], selects: [] as string[] }));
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
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/lib/production.functions", () => ({
  createPhase7Dispatch: vi.fn(),
  createPhase7PpapPackage: vi.fn(),
  decidePhase7PpapPackage: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select(fields: string) {
        state.selects.push(fields);
        return this;
      },
      order() {
        return this;
      },
      range(start: number) {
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
                units: [{ production_unit: { serial_number: "SN-123" } }],
              },
            ]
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
  expect(state.selects[0]).toContain("customers(id,legal_name,display_name,customer_code)");
  cleanup();
  state.permissions.push("customer_service.view", "customer_service.edit");
  page(Dispatch);
  expect(await screen.findByText("Register complaint")).toBeTruthy();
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
