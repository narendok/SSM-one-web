/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { IqcSample } from "./IqcSample";
afterEach(cleanup);
it("distinguishes omitted counts from measured zero and blocks inconsistent samples", () => {
  render(<IqcSample received={5} disabled={false}>{(data,invalid) =>
    <button disabled={invalid}>{data ? JSON.stringify(data) : "Unmeasured"}</button>}</IqcSample>);
  const button = screen.getByRole("button") as HTMLButtonElement;
  expect(button.textContent).toBe("Unmeasured");
  expect(button.disabled).toBe(false);
  for (const [checked,bad] of [["2",""],["","1"],["6","1"],["2","3"],["1.5","0"],["0","0"],["1","-1"],[" ","0"],["3","0"]]) {
    fireEvent.change(screen.getByLabelText("Inspected"),{target:{value:checked}});
    fireEvent.change(screen.getByLabelText("Defective"),{target:{value:bad}});
    expect(button.disabled).toBe(checked!=="3");
  }
  expect(button.textContent).toBe('{"inspected":3,"defective":0}');
});
