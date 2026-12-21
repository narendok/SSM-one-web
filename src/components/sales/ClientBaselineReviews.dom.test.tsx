/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ClientBaselineReviews } from "./ClientBaselineReviews";

const { read, sign } = vi.hoisted(() => ({ read: vi.fn(), sign: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/sales-client-baseline.functions", () => ({
  readClientBaselineReviews: read,
  signClientBaselineReview: sign,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("displays the issued scope and signs the rendered review and revision together", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  const signedAt = "2026-10-19T00:00:00Z";

  read.mockResolvedValue([
    {
      id: "review-one",
      specification_version_id: "specification-revision-one",
      specification_reference: "MASTER-001 · revision 1",
      review_scope: { guidedParameters: [{ id: "INT-0047", value: "12 V", question: "Voltage at sign-off?", unit: "V" }] },
      signed_at: null,
    },
  ]);
  sign.mockResolvedValue(signedAt);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );

  const signButton = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Sign this revision",
  });
  expect(signButton.disabled).toBe(true);
  expect(screen.getByText("Voltage at sign-off?")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "DVP preview" }));
  expect(screen.getByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByText("Unit · V")).toBeTruthy();
  await user.click(screen.getByRole("checkbox"));
  await user.click(signButton);
  expect(sign).toHaveBeenCalledWith({
    data: { reviewId: "review-one", versionId: "specification-revision-one" },
  });
  expect((await screen.findByRole("status")).textContent).toMatch(/Signed on/);
  expect(client.getQueryData(["client-baseline-reviews", "client-one"])).toEqual([
    expect.objectContaining({ id: "review-one", signed_at: signedAt }),
  ]);
  expect(read).toHaveBeenCalledTimes(1);
});

it("requires fresh confirmation when an issued revision changes", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  const review = {
    id: "review-one",
    specification_version_id: "version-one",
    specification_reference: "MASTER-001 · revision 1",
    review_scope: { guidedParameters: [{ id: "INT-0001", value: "12 V" }] },
    signed_at: null,
  };
  read.mockResolvedValue([review]);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Sign this revision" });
  await user.click(screen.getByRole("checkbox"));
  client.setQueryData(["client-baseline-reviews", "client-one"], [{
    ...review, specification_version_id: "version-two", specification_reference: "MASTER-001 · revision 2",
  }]);
  await screen.findByText(/I approve the selected scope for MASTER-001 · revision 2/);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign this revision" }).disabled).toBe(true);
  expect(sign).not.toHaveBeenCalled();
});

it("recovers the issued review after a failed read without submitting a signature", async () => {
  const client = new QueryClient();
  const user = userEvent.setup();
  read.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce([{
    id: "review-one",
    specification_version_id: "version-one",
    specification_reference: "MASTER-001 · revision 1",
    review_scope: { guidedParameters: [{ id: "INT-0001", value: "12 V" }] },
    signed_at: null,
  }]);
  render(
    <QueryClientProvider client={client}>
      <ClientBaselineReviews actorId="client-one" />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Retry loading reviews" }));
  expect(await screen.findByRole("cell", { name: "12 V" })).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign this revision" }).disabled).toBe(true);
  expect(sign).not.toHaveBeenCalled();
});
