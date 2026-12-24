import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readRegisterPages } from "@/lib/register-pages";
import { Button } from "@/components/ui/button";
import type { HrEmployeeOnboardingItem } from "@/lib/hr";
import { toast } from "sonner";

export function AssignITStep({
  item,
  actorId,
}: {
  item: HrEmployeeOnboardingItem;
  actorId: string;
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [owner, setOwner] = useState("");
  const staff = useQuery({
    queryKey: ["onboarding-it-directory", actorId],
    enabled: editing,
    queryFn: async ({ signal }) =>
      (
        await readRegisterPages("IT assignment directory", (from, to) =>
          supabase
            .from("employees")
            .select("id,user_id,display_name,employee_code", { count: "exact" })
            .eq("employment_status", "ACTIVE")
            .not("user_id", "is", null)
            .order("display_name")
            .order("id")
            .range(from, to)
            .abortSignal(signal),
        )
      ).data,
  });
  const save = useMutation({
    mutationFn: async () => {
      const rpc = supabase as unknown as {
        rpc(
          name: "assign_onboarding_it_step",
          args: { p_step: string; p_previous: string | null; p_owner: string },
        ): PromiseLike<{ data: string | null; error: unknown }>;
      };
      const result = await rpc.rpc("assign_onboarding_it_step", {
        p_step: item.id,
        p_previous: item.owner_user_id ?? null,
        p_owner: owner,
      });
      if (result.error || result.data !== item.id) throw new Error("Assignment not confirmed");
    },
    onSuccess: () => {
      setEditing(false);
      setOwner("");
      toast.success("IT task assigned");
    },
    onError: () => toast.error("Assignment could not be confirmed. Refresh and check the owner."),
    onSettled: () => client.invalidateQueries({ queryKey: ["hr_employee_onboarding"] }),
  });
  if (!editing)
    return (
      <Button size="sm" variant="link" onClick={() => setEditing(true)}>
        {item.owner_user_id ? "Review IT owner" : "Assign IT owner"}
      </Button>
    );
  const current = staff.data?.find((e) => e.user_id === item.owner_user_id);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {staff.isError ? (
        <Button variant="link" onClick={() => void staff.refetch()}>
          Retry employee list
        </Button>
      ) : staff.isPending ? (
        <span>Loading employees…</span>
      ) : (
        <>
          <span>
            Current owner ·{" "}
            {item.owner_user_id
              ? current?.display_name || current?.employee_code || "Outside active directory"
              : "Unassigned"}
          </span>
          <select
            className="max-w-full rounded border bg-background p-1"
            aria-label={"IT owner for " + item.title}
            value={owner}
            disabled={save.isPending}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">Select active employee</option>
            {staff.data
              .filter((e) => e.user_id && e.user_id !== item.owner_user_id)
              .map((e) => (
                <option key={e.id} value={e.user_id!}>
                  {[e.display_name, e.employee_code].filter(Boolean).join(" · ") ||
                    e.id.slice(0, 8)}
                </option>
              ))}
          </select>
          <Button
            size="sm"
            disabled={
              !owner ||
              save.isPending ||
              staff.isFetching ||
              !staff.data.some((e) => e.user_id === owner)
            }
            onClick={() => save.mutate()}
          >
            Save owner
          </Button>
        </>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={save.isPending}
        onClick={() => {
          setEditing(false);
          setOwner("");
        }}
      >
        Cancel
      </Button>
    </div>
  );
}
