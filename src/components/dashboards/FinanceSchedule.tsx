import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { PermissionGate } from "@/components/PermissionGate";
import { PaymentSummary, usePaymentDay } from "@/components/phase6/PaymentSummary";
import { collectPages } from "@/components/phase6/readMilestones";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export function FinanceSchedule({ actor }: { actor: string }) {
  return <PermissionGate permission="finance.view"><Schedule actor={actor} /></PermissionGate>;
}

function Schedule({ actor }: { actor: string }) {
  const today = usePaymentDay(true);
  const navigate = useNavigate();
  const schedule = useQuery({
    queryKey: ["payment_milestones", actor, "dashboard-schedule"],
    queryFn: ({ signal }) => collectPages(async offset => {
      const { data, count, error } = await supabase.from("payment_milestones")
        .select("id,status,due_date,currency,amount", { count: "exact" })
        .in("status", ["APPROVED", "BLOCKED"]).order("id")
        .range(offset, offset + 499).abortSignal(signal);
      if (error || !data || count === null) throw new Error("Payment schedule unavailable");
      return { data, count };
    }),
    refetchInterval: 60000,
  });
  if (schedule.isPending) return <p role="status">Loading payment schedule…</p>;
  if (schedule.isError) return <p role="alert">Payment schedule unavailable.
    <Button variant="link" onClick={() => void schedule.refetch()}>Retry schedule</Button>
  </p>;
  return <section className="space-y-2 rounded-lg border p-4">
    <h2 className="font-semibold">Approved and blocked payments</h2>
    <PaymentSummary rows={schedule.data} today={today} selected="" choose={value =>
      void navigate({ to: "/finance/payment-plans", search: {
        order: undefined, status: undefined, schedule: value,
      } })} />
  </section>;
}
