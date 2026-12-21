/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { IntakeGroupPreview } from "./IntakeGroupPreview";

it("requires a group and previews only selected stable IDs without a submission bridge", () => {
  render(<IntakeGroupPreview />);
  fireEvent.click(screen.getByText(/groups selected/));
  const boxes = screen.getAllByRole("checkbox");
  boxes.forEach((box) => fireEvent.click(box));
  const preview = screen.getByRole("button", { name: "Preview wizard" });
  expect(preview).toHaveProperty("disabled", true);
  fireEvent.click(boxes[5]);
  fireEvent.click(boxes[1]);
  fireEvent.click(preview);
  expect(screen.getByTitle("Sales intake preview").getAttribute("src"))
    .toBe("/auto-guided-requirement-wizard.html?previewGroups=2,6");
});
