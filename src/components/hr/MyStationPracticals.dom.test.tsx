/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MyStationPracticals } from "./MyStationPracticals";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => { cleanup(); rpc.mockReset(); });

it.each(["L1", "QA"])("submits the selected %s practical and refreshes the list", async reviewer => {
  const row = { employee_id: "employee", employee_name: "Jo", employee_code: "E1", station_id: "station",
    station_code: "EOL-01", reviewer, practical_id: reviewer === "QA" ? "saved" : null,
    evidence_ref: reviewer === "QA" ? "REF" : null };
  rpc.mockReturnValueOnce({ range: async () => ({ data: [row] }) })
    .mockResolvedValueOnce({ data: "saved" }).mockReturnValueOnce({ range: async () => ({ data: [] }) });
  render(<QueryClientProvider client={new QueryClient()}><MyStationPracticals actorId="lead" /></QueryClientProvider>);
  const select = await screen.findByLabelText("Station assessment") as HTMLSelectElement;
  fireEvent.change(select, { target: { value: select.options[1].value } });
  if (reviewer === "QA") expect(screen.queryByRole("textbox")).toBeNull();
  else fireEvent.change(screen.getByRole("textbox"), { target: { value: " REF " } });
  const sign = screen.getByText("Sign as " + reviewer);
  fireEvent.click(sign);
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(sign);
  await waitFor(() => expect(screen.queryByLabelText("Station assessment")).toBeNull());
  expect(rpc).toHaveBeenCalledWith("sign_station_practical", {
    p_employee: "employee", p_station: "station", p_evidence: "REF", p_role: reviewer,
  });
});
