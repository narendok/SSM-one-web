import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
const schema = z.discriminatedUnion("pending", [
  z.object({ pending: z.literal(false) }),
  z.object({
    pending: z.literal(true),
    attempt: z.string().uuid(),
    recipient: z.string(),
    started: z.string(),
    canResolve: z.boolean(),
  }),
]);
async function call(args: Record<string, string>) {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    name: "review_purchase_dispatch",
    args: Record<string, string>,
  ) => Promise<{ data: unknown; error: { code: string } | null }>;
  const r = await rpc("review_purchase_dispatch", args);
  if (r.error)
    throw new Error(
      r.error.code === "PGRST202"
        ? "Dispatch review awaits backend activation."
        : "Refresh and verify the dispatch record.",
    );
  return r.data;
}
export function DispatchReview({
  id,
  resolved,
  children,
}: {
  id: string;
  resolved: () => void;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const [ref, setRef] = useState("");
  const q = useQuery({
    queryKey: ["po-dispatch", user?.id, id],
    enabled: !!user,
    queryFn: async () => schema.parse(await call({ p_po: id })),
    retry: false,
    refetchInterval: 60000,
  });
  const save = useMutation({
    mutationFn: async (result: string) => {
      if (!q.data?.pending || !q.data.canResolve) throw new Error("Refresh dispatch.");
      const attempt = q.data.attempt;
      const data = await call({
        p_po: id,
        p_attempt: attempt,
        p_result: result,
        p_reference: ref.trim(),
      });
      if (
        !z.object({ resolved: z.literal(attempt), result: z.literal(result) }).safeParse(data)
          .success
      )
        throw new Error("Refresh to confirm the record.");
    },
    onSuccess: () => {
      setRef("");
      void q.refetch();
      resolved();
      toast.success("Dispatch reconciled. No new email sent.");
    },
  });
  if (q.error)
    return (
      <p role="alert">
        {q.error.message}{" "}
        <Button variant="link" onClick={() => void q.refetch()}>
          Retry
        </Button>
      </p>
    );
  if (!q.data) return <p>Checking dispatch…</p>;
  if (!q.data.pending) return <>{children}</>;
  return (
    <div className="space-y-2 text-sm">
      <p role="alert">
        Dispatch pending · {q.data.recipient} · {new Date(q.data.started).toLocaleString()}. Verify
        the mail provider record before sending again.
      </p>
      {q.data.canResolve ? (
        <>
          <Input
            aria-label="Provider reference"
            placeholder="Provider evidence reference"
            maxLength={250}
            value={ref}
            onChange={(e) => setRef(e.target.value)}
          />
          {["ACCEPTED", "REFUSED"].map((result) => (
            <Button
              key={result}
              variant="outline"
              disabled={ref.trim().length < 3 || save.isPending}
              onClick={() => save.mutate(result)}
            >
              {result === "ACCEPTED" ? "Confirm provider accepted" : "Confirm provider refused"}
            </Button>
          ))}
          {save.error && <p role="alert">{save.error.message}</p>}
        </>
      ) : (
        <p>Purchase lead review becomes available after 15 minutes.</p>
      )}
    </div>
  );
}
