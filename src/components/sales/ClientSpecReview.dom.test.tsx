/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, it, vi, expect } from "vitest";
import { ClientSpecReview } from "./ClientSpecReview";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const generated = "Selected Master Parameters (2):\nINT-0012: North\nINT-0682: Thermal";
const draft = {
  title: "Pilot",
  customerReference: "C-24",
  description: "Manual note\n" + generated,
  generated,
  policy: { revision: 4, groups: [1, 3] },
  rows: [
    { id: "INT-0012", value: "North" },
    { id: "INT-0682", value: "Thermal" },
  ],
};
function setup() {
  const apply = vi.fn();
  render(<ClientSpecReview draft={draft} disabled={false} onApply={apply} />);
  fireEvent.click(screen.getByText("Review spec sheet"));
  return apply;
}
it("keeps filtered rows and manual notes while applying a corrected answer", () => {
  const apply = setup();
  expect(screen.getByText("Pilot")).toBeTruthy();
  expect(screen.getByText(/C-24/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Answer for INT-0012"), { target: { value: " " } });
  fireEvent.change(screen.getByLabelText("Find parameter"), { target: { value: "thermal" } });
  expect(screen.queryByLabelText("Answer for INT-0012")).toBeNull();
  expect(screen.getByText("Apply changes").hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("Find parameter"), { target: { value: "0012" } });
  fireEvent.change(screen.getByLabelText("Answer for INT-0012"), { target: { value: "South" } });
  fireEvent.click(screen.getByText("Apply changes"));
  expect(apply).toHaveBeenCalledWith(
    [{ id: "INT-0012", value: "South" }, draft.rows[1]],
    "Manual note",
  );
});
it("retains edits on cancelled dismissal and discards without writing", () => {
  const apply = setup();
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.change(screen.getByLabelText("Answer for INT-0012"), { target: { value: "South" } });
  fireEvent.click(screen.getByText("Back to form"));
  expect(screen.getByDisplayValue("South")).toBeTruthy();
  fireEvent.click(screen.getByText("Back to form"));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(apply).not.toHaveBeenCalled();
});
