/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { AuthProvider, useAuth } from "./useAuth";

const mock = vi.hoisted(() => ({
  authChange: null as ((event: string, session: Session) => void) | null,
  readRole: vi.fn(),
}));

vi.mock("@/lib/demo-auth", () => ({
  DEMO_AUTH_CHANGE_EVENT: "demo-auth-test",
  getStoredTestSession: () => null,
  clearStoredTestSession: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: (callback: typeof mock.authChange) => {
        mock.authChange = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
    from: (table: string) => ({
      select: () => ({ eq: (_column: string, id: string) => ({
        maybeSingle: () => table === "user_roles" ? mock.readRole(id) : Promise.resolve({ data: null }),
      }) }),
    }),
  },
}));

afterEach(() => {
  cleanup();
  mock.readRole.mockReset();
  mock.authChange = null;
});

function SessionStatus() {
  const { user, role, loading } = useAuth();
  return <p>{user?.id ?? "signed out"}: {loading ? "loading" : role ?? "no role"}</p>;
}

it("ignores a previous account's role when its identity read finishes late", async () => {
  let resolveFirst!: (result: { data: { role: string } }) => void;
  mock.readRole.mockImplementation((id: string) =>
    id === "first"
      ? new Promise((resolve) => { resolveFirst = resolve; })
      : Promise.resolve({ data: { role: "member" } }),
  );
  render(<AuthProvider><SessionStatus /></AuthProvider>);
  await screen.findByText("signed out: no role");

  await act(async () => mock.authChange?.("SIGNED_IN", { user: { id: "first" } } as Session));
  expect(screen.getByText("first: loading")).toBeTruthy();
  await waitFor(() => expect(mock.readRole).toHaveBeenCalledWith("first"));
  await act(async () => mock.authChange?.("SIGNED_IN", { user: { id: "second" } } as Session));
  await screen.findByText("second: member");
  await act(async () => resolveFirst({ data: { role: "admin" } }));
  expect(screen.getByText("second: member")).toBeTruthy();
});