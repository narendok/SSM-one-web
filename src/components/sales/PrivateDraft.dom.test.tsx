/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, it, vi, expect } from "vitest";
import { PrivateDraft } from "./PrivateDraft";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const scope = { customerIds: [crypto.randomUUID()], opportunityIds: [crypto.randomUUID()] };
const body = {
  title: "Pilot",
  customerReference: "C1",
  description: "test",
  generated: "",
  policy: { revision: 2, groups: [1, 7] },
  rows: [{ id: "INT-0012", value: "India" }],
};
const restore = vi.fn();
function open(data = body) {
  return render(
    <PrivateDraft
      scope={scope}
      body={data}
      restore={restore}
      disabled={false}
      setWorking={vi.fn()}
    />,
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("resumes the saved groups, answers and notes after remount and continues that revision", async () => {
  let saved: unknown;
  rpc.mockImplementation(async (_, args) => {
    if (args.p_body) saved = structuredClone(args.p_body);
    return { data: { revision: 1, body: saved }, error: null };
  });
  const view = open();
  fireEvent.click(screen.getByText("Save private draft"));
  await screen.findByText(/Saved private draft 1/);
  expect(rpc).toHaveBeenLastCalledWith("private_intake_draft", {
    p_customer: scope.customerIds[0],
    p_opportunity: scope.opportunityIds[0],
    p_expected: 0,
    p_body: body,
  });
  view.unmount();
  const resumed = open({ ...body, title: "", customerReference: "", description: "", rows: [] });
  fireEvent.click(screen.getByText("Resume saved draft"));
  await screen.findByText(/Unsaved changes since private draft/);
  expect(restore).toHaveBeenCalledWith(body);
  resumed.rerender(
    <PrivateDraft
      scope={scope}
      body={body}
      restore={restore}
      disabled={false}
      setWorking={vi.fn()}
    />,
  );
  expect(screen.getByText(/Resumed private draft 1/)).toBeTruthy();
  rpc.mockResolvedValueOnce({ error: { code: "40001" } });
  fireEvent.click(screen.getByText("Save private draft"));
  await screen.findByText(/already exists or changed/);
  expect(rpc).toHaveBeenLastCalledWith(
    "private_intake_draft",
    expect.objectContaining({ p_expected: 1 }),
  );
  resumed.unmount();
});
it("does not confirm a different returned answer", async () => {
  rpc.mockResolvedValue({ data: { revision: 1, body: { ...body, rows: [] } } });
  open();
  fireEvent.click(screen.getByText("Save private draft"));
  await screen.findByText(/unconfirmed/);
  expect(restore).not.toHaveBeenCalled();
});
