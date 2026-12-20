/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DriveNode } from "@/lib/drive";
import { ShareNodeDialog } from "./ShareNodeDialog";

const { createShareLink } = vi.hoisted(() => ({ createShareLink: vi.fn() }));
vi.mock("@/lib/drive", () => ({
  createShareLink,
  fetchShareLinks: async () => [],
  revokeShareLink: vi.fn(),
}));
afterEach(cleanup);

it("copies the signed-in Vault route without creating an external grant", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ShareNodeDialog node={{ id: "vault-node", name: "Report" } as DriveNode}
          onOpenChange={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy portal link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(
      new URL("/drive?node=vault-node", window.location.origin).href,
    ));
    expect(createShareLink).not.toHaveBeenCalled();
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
