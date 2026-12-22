// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ProjectMaterials } from "@/components/projects/ProjectMaterials";

const mock = vi.hoisted(() => ({ range: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => {
    const builder = { select: () => builder, eq: mock.eq, order: () => builder, range: mock.range };
    mock.eq.mockReturnValue(builder);
    return builder;
  } },
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ProjectMaterials actor="staff" projectId="p" /></QueryClientProvider>);
  return client;
}
const row = { id: "a", project_id: "p", quantity: 9, quantity_returned: 2 };

it("counts closed and open pages and reconciles after a return", async () => {
  mock.range.mockResolvedValueOnce({ data: [row], count: 2 })
    .mockResolvedValueOnce({ data: [{ ...row, id: "b", quantity: 2 }], count: 2 });
  const client = show();
  expect(await screen.findByText("7 pcs")).toBeTruthy();
  expect(screen.getByText("11 pcs")).toBeTruthy();
  expect(screen.getByText("4 pcs")).toBeTruthy();
  expect(mock.eq).toHaveBeenCalledWith("project_id", "p");
  mock.range.mockResolvedValue({ data: [{ ...row, quantity_returned: 9 }, { ...row, id: "b", quantity: 2 }], count: 2 });
  await client.invalidateQueries({ queryKey: ["assignments_all"] });
  expect(await screen.findByText("0 pcs")).toBeTruthy();
});
it.each([{ ...row, project_id: "other" }, { ...row, quantity_returned: 10 }])("suppresses invalid balances", async item => {
  mock.range.mockResolvedValue({ data: [item], count: 1 });
  show();
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText(/ pcs$/)).toBeNull();
});
