import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { readRegisterPages } from "@/lib/register-pages";
import { updateEmployeeOnboardingItem } from "@/lib/hr.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";

export function PersonalOnboarding({ actor }: { actor: string }) {
  const client = useQueryClient();
  const update = useServerFn(updateEmployeeOnboardingItem);
  const steps = useQuery({
    queryKey: ["hr_employee_onboarding", "assigned", actor],
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const { data } = await readRegisterPages("assigned onboarding steps", (start, end) =>
        supabase
          .from("hr_employee_onboarding_items")
          .select(
            "id,onboarding_id,title,description,due_date,is_required,owner_kind,owner_user_id,status,onboarding:hr_employee_onboardings(id,status,employee:employees!hr_employee_onboardings_employee_id_fkey(display_name,employee_code))",
            { count: "exact" },
          )
          .eq("owner_user_id", actor)
          .in("status", ["pending", "in_progress"])
          .order("due_date", { nullsFirst: false })
          .order("id")
          .range(start, end)
          .abortSignal(signal),
      );
      const owned = data.filter((row) => row.owner_user_id === actor);
      const hidden = owned.filter((row) => !row.onboarding);
      const active = new Set<string>();
      let unavailable = false;
      for (let i = 0; i < hidden.length; i += 100) {
        const rpc = supabase as unknown as {
          rpc(
            name: "my_active_onboarding_steps",
            args: { p_ids: string[] },
          ): PromiseLike<{ data: string[] | null; error: unknown }>;
        };
        const result = await rpc.rpc("my_active_onboarding_steps", {
          p_ids: hidden.slice(i, i + 100).map((row) => row.id),
        });
        if (result.error || !Array.isArray(result.data)) {
          unavailable = true;
          break;
        }
        result.data.forEach((id) => active.add(id));
      }
      return {
        unavailable,
        rows: owned.filter((row) =>
          row.onboarding ? row.onboarding.status === "in_progress" : active.has(row.id),
        ),
      };
    },
  });
  const finish = useMutation({
    mutationFn: async (itemId: string) => {
      const result = await update({ data: { itemId, status: "completed" } });
      if (result.id !== itemId || result.status !== "completed")
        throw new Error("Unconfirmed completion");
    },
    onSuccess: () => {
      toast.success("Onboarding step completed");
    },
    onError: () => {
      toast.error(
        "Completion could not be verified. Check the refreshed checklist before retrying.",
      );
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["hr_employee_onboarding"] }),
  });
  if (steps.isError)
    return (
      <p role="alert">
        Assigned onboarding steps unavailable.
        <Button variant="link" onClick={() => void steps.refetch()}>
          Retry checklist
        </Button>
      </p>
    );
  if (!steps.data || (!steps.data.rows.length && !steps.data.unavailable)) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-medium">My onboarding tasks ({steps.data.rows.length})</h2>
      {steps.data.unavailable && (
        <p role="alert">
          Some assignments could not be confirmed.{" "}
          <Button variant="link" onClick={() => void steps.refetch()}>
            Retry
          </Button>
        </p>
      )}
      <ul className="divide-y">
        {steps.data.rows.map((step) => (
          <li
            key={step.id}
            className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"
          >
            <div>
              <p className="font-medium">{step.title}</p>
              <p>
                {step.onboarding?.employee
                  ? [step.onboarding.employee.display_name, step.onboarding.employee.employee_code]
                      .filter(Boolean)
                      .join(" · ")
                  : "Onboarding " + step.onboarding_id.slice(0, 8)}
              </p>
              <p className="text-muted-foreground">
                {step.owner_kind} · {step.is_required ? "Required" : "Optional"} ·{" "}
                {!step.due_date ? (
                  "No due date"
                ) : step.due_date < today ? (
                  <span className="text-destructive">Overdue · {step.due_date}</span>
                ) : step.due_date === today ? (
                  "Due today (UTC)"
                ) : (
                  "Due " + step.due_date
                )}
              </p>
              {step.description && (
                <p className="whitespace-pre-wrap break-words">{step.description}</p>
              )}
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={finish.isPending || steps.isFetching}
              onClick={() => finish.mutate(step.id)}
            >
              Mark complete
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
