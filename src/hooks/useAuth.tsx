import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  getStoredTestSession,
  clearStoredTestSession,
  DEMO_AUTH_CHANGE_EVENT,
  type StoredDemoSession,
} from "@/lib/demo-auth";

type Role = "admin" | "member" | "purchase" | "storekeeper" | "project_manager" | "lead_engineer";

interface AuthCtx {
  user: User | null;
  session: Session | null;
  role: Role | null;
  displayName: string | null;
  employeeStatus: string | null;
  permissions: string[];
  loading: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({
  user: null,
  session: null,
  role: null,
  displayName: null,
  employeeStatus: null,
  permissions: [],
  loading: true,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [employeeStatus, setEmployeeStatus] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const identityVersion = useRef(0);
  const loadIdentity = useCallback(async (user: User, version: number) => {
    const [roleResult, profileResult, employeeResult] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
      supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
      supabase.from("employees").select("id, display_name, employment_status").eq("user_id", user.id).maybeSingle(),
    ]);

    if (version !== identityVersion.current) return;
    setRole((roleResult.data?.role as Role | undefined) ?? "member");
    setDisplayName(employeeResult.data?.display_name ?? profileResult.data?.display_name ?? user.user_metadata?.display_name ?? null);
    setEmployeeStatus(employeeResult.data?.employment_status ?? null);

    if (!employeeResult.data?.id) {
      setPermissions([]);
      return;
    }

    const { data } = await supabase
      .from("employee_access_roles")
      .select("access_roles(access_role_permissions(permissions(key)))")
      .eq("employee_id", employeeResult.data.id);
    const keys = (data ?? []).flatMap((assignment) => {
      const accessRole = assignment.access_roles as unknown as { access_role_permissions?: { permissions?: { key?: string | null } | null }[] } | null;
      return (accessRole?.access_role_permissions ?? []).flatMap((item) => item.permissions?.key ? [item.permissions.key] : []);
    });
    if (version === identityVersion.current) setPermissions([...new Set(keys)]);
  }, []);

  useEffect(() => {
    let disposed = false;

    function applySession(next: Session | null, demo?: StoredDemoSession | null) {
      if (disposed) return;
      const version = ++identityVersion.current;
      setSession(demo?.session ?? next);
      setRole(demo?.role ?? null);
      setDisplayName(demo?.displayName ?? null);
      setEmployeeStatus(demo ? "active" : null);
      setPermissions(demo?.permissions ?? []);
      setLoading(Boolean(next && !demo));
      if (next && !demo) {
        // Start in a new task so Supabase can release its auth lock first.
        window.setTimeout(() => {
          if (version !== identityVersion.current) return;
          void loadIdentity(next.user, version)
            .catch(() => {
              if (version === identityVersion.current) {
                setRole(null);
                setPermissions([]);
              }
            })
            .finally(() => {
              if (version === identityVersion.current) setLoading(false);
            });
        }, 0);
      }
    }

    function restoreCurrentSession() {
      const demo = getStoredTestSession();
      if (demo) {
        applySession(null, demo);
        return;
      }
      const version = ++identityVersion.current;
      setLoading(true);
      void supabase.auth.getSession().then(({ data }) => {
        if (version === identityVersion.current) applySession(data.session, getStoredTestSession());
      }).catch(() => {
        if (version === identityVersion.current) applySession(null, getStoredTestSession());
      });
    }

    window.addEventListener(DEMO_AUTH_CHANGE_EVENT, restoreCurrentSession);
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      applySession(next, getStoredTestSession());
    });
    restoreCurrentSession();

    return () => {
      disposed = true;
      ++identityVersion.current;
      window.removeEventListener(DEMO_AUTH_CHANGE_EVENT, restoreCurrentSession);
      sub.subscription.unsubscribe();
    };
  }, [loadIdentity]);

  const signOut = async () => {
    clearStoredTestSession();
    await supabase.auth.signOut();
  };

  return (
    <Ctx.Provider value={{ user: session?.user ?? null, session, role, displayName, employeeStatus, permissions, loading, signOut }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
