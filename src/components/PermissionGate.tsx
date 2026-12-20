import type { ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";

export function usePermission(permission: string | string[]) {
  const { role, permissions, employeeStatus, loading } = useAuth();
  const requestedPermissions = Array.isArray(permission) ? permission : [permission];
  const allowed = role === "admin" || requestedPermissions.some((key) => permissions.includes(key));
  return loading ? null : employeeStatus !== "SUSPENDED" && employeeStatus !== "EXITED" && allowed;
}

export function PermissionGate({ permission, children, fallback = null }: { permission: string | string[]; children: ReactNode; fallback?: ReactNode }) {
  const allowed = usePermission(permission);
  if (allowed === null) return null;
  return <>{allowed ? children : fallback}</>;
}