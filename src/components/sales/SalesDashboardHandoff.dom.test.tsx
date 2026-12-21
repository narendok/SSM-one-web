/** @vitest-environment jsdom */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/sales";

const permissions = vi.hoisted(() => ({ manage: false }));
vi.mock("@/components/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: ReactNode }) => children,
  usePermission: (name: string) => name === "sales.manage" && permissions.manage,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "sales" } }) }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useLocation: () => ({ pathname: "/sales" }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/sales/SalesDashboard", () => ({
  SalesDashboard: ({ onOpenEnquiry }: { onOpenEnquiry: (item: { id: string }) => void }) =>
    <button onClick={() => onOpenEnquiry({ id: "saved" })}>Open saved enquiry</button>,
}));
vi.mock("@/components/lifecycle/StructuredTemplatePreview", () => ({ StructuredTemplatePreview: () => null }));
vi.mock("@/components/lifecycle/StructuredPreviewExitBoundary", () => ({ StructuredPreviewExitDialog: () => null }));
vi.mock("@/components/sales/SalesOpportunityPipeline", () => ({ SalesOpportunityPipeline: () => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/tasks", () => ({ fetchTasks: async () => [] }));
vi.mock("@/lib/sales", () => ({ fetchSalesOverview: vi.fn() }));
vi.mock("@/lib/sales.functions", () => ({ createCustomer: vi.fn(), createSalesEnquiry: vi.fn(), createSalesOpportunity: vi.fn() }));
vi.mock("@/lib/master-specifications.functions", () => ({ saveMasterSpecification: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));

vi.mock("./OpportunityDetail", () => ({
  OpportunityDetail: ({ opportunity, onOpenSourceEnquiry }: { opportunity: { name: string }; onOpenSourceEnquiry: () => void }) =>
    <button onClick={onOpenSourceEnquiry}>{opportunity.name}</button>,
}));
afterEach(cleanup);
it.each([false, true])("checks sales.manage before starting from a saved enquiry (%s)", (manage) => {
  permissions.manage = manage;
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const customer = { id: "customer", legal_name: "Northwind", customer_code: "C1" };
  client.setQueryData(["sales_overview", "sales"], {
    customers: [customer], contacts: [], employees: [], opportunities: [
      { id: "opp", enquiry_id: "saved", name: "Existing pilot", stage: "draft", status: "draft" },
      { id: "other", enquiry_id: "different", name: "Other pilot", stage: "draft", status: "draft" },
    ], masterSpecifications: [], baselines: [], requirements: [],
    enquiries: [{ id: "saved", customer, enquiry_number: "ENQ-1", status: "draft",
      requirement_summary: "Pilot\n\nSelected Master Parameters (1):\nINT-0012: Region A" }],
  });
  const Page = Route.options.component!;
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Open saved enquiry"));
  expect(screen.getByText("ENQ-1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open linked opportunity" }));
  fireEvent.click(screen.getByRole("button", { name: "Existing pilot" }));
  expect(screen.getByText("ENQ-1")).toBeTruthy();
  const start = screen.queryByRole("button", { name: "Start proposed project" });
  if (!manage) return expect(start).toBeNull();
  fireEvent.click(start!);
  expect(screen.getByLabelText("Value for INT-0012")).toHaveProperty("value", "Region A");
});
