import type { SupabaseClient } from "@supabase/supabase-js";

type Directory = Pick<SupabaseClient["auth"]["admin"], "listUsers">;

export async function findEmployeeAccount(directory: Directory, email: string) {
  const target = email.trim().toLowerCase();
  const seen = new Set<string>();
  const perPage = 1000;
  let expected: number | undefined;
  const unavailable = "Could not verify the employee account directory. Refresh before inviting.";
  for (let page = 1; ; page++) {
    const {data,error} = await directory.listUsers({page,perPage});
    if (error || !Array.isArray(data?.users)) throw new Error(unavailable);
    if (data.total > 0) {
      expected ??= data.total;
      if (expected !== data.total) throw new Error(unavailable);
    }
    for (const user of data.users) {
      if (!user.id || seen.has(user.id)) throw new Error(unavailable);
      seen.add(user.id);
    }
    if (expected !== undefined && seen.size > expected) throw new Error(unavailable);
    const found = data.users.find(user => user.email?.trim().toLowerCase() === target);
    if (found) return found;
    if (!data.users.length) {
      if (data.nextPage || (expected !== undefined && seen.size !== expected)) throw new Error(unavailable);
      return null;
    }
    if (expected !== undefined && seen.size === expected && !data.nextPage) return null;
    // Some directory responses omit pagination headers. Confirm the end with an empty page.
  }
}

export async function confirmEmployeeLink(
  client: Pick<typeof import("@/integrations/supabase/client.server").supabaseAdmin, "from">,
  employee: { id: string; official_email: string; employment_status: string },
  accountId: string,
  activate: boolean,
) {
  if (!["INVITED", "ACTIVE"].includes(employee.employment_status)) return false;
  const status = activate ? "ACTIVE" : employee.employment_status;
  const { data, error } = await client.from("employees")
    .update({ user_id: accountId, employment_status: status })
    .eq("id", employee.id).eq("official_email", employee.official_email)
    .eq("employment_status", employee.employment_status).is("user_id", null)
    .select("id,user_id,employment_status").maybeSingle();
  return !error && data?.id === employee.id && data.user_id === accountId && data.employment_status === status;
}
