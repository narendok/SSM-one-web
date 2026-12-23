import { useState } from "react";
import { z } from "zod";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const schema = z.object({
  owner: z.string().uuid().nullable(),
  choices: z.array(
    z.object({ id: z.string().uuid(), name: z.string(), code: z.string().nullable() }),
  ),
});
async function assignment(id: string, owner?: string, previous?: string | null) {
  const call = supabase.rpc.bind(supabase) as unknown as (
    name: "purchase_delivery_owner",
    args: { p_order: string; p_owner?: string; p_previous?: string | null },
  ) => Promise<{ data: unknown; error: { code: string } | null }>;
  const result = await call("purchase_delivery_owner", {
    p_order: id,
    p_owner: owner,
    p_previous: previous,
  });
  if (result.error?.code === "PGRST202")
    throw new Error("Delivery assignments await backend activation.");
  if (result.error) throw new Error("Check Purchase lead access and refresh the assignment.");
  return schema.parse(result.data);
}
export function DeliveryOwner({
  id,
  actor,
  number,
}: {
  id: string;
  actor: string;
  number: string;
}) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const query = useQuery({
    queryKey: ["po-owner", actor, id],
    enabled: open,
    gcTime: 0,
    retry: false,
    queryFn: () => assignment(id),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!query.data || !next) throw new Error("Choose an eligible buyer.");
      const result = await assignment(id, next, query.data.owner);
      if (result.owner !== next) throw new Error("Assignment not confirmed.");
    },
    onSuccess: () => {
      toast.success("Delivery owner updated");
      setOpen(false);
    },
  });
  const current = query.data?.choices.find((c) => c.id === query.data?.owner);
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!save.isPending) setOpen(v);
        }}
      >
        <Button
          variant="link"
          size="sm"
          className="px-0"
          onClick={() => {
            save.reset();
            setNext("");
            setOpen(true);
          }}
        >
          Delivery owner
        </Button>
        <DialogContent>
          <DialogTitle>Delivery owner · {number}</DialogTitle>
          <DialogDescription>
            Purchase leads can assign the buyer who receives the pre-delivery reminder. Overdue
            escalation stays with the Purchase lead and authorized project manager.
          </DialogDescription>
          {query.isFetching ? (
            <p>Loading buyers…</p>
          ) : query.error ? (
            <p role="alert">{query.error.message}</p>
          ) : (
            query.data && (
              <>
                <p>Current owner · {current?.name ?? "No eligible buyer assigned"}</p>
                <select
                  className="rounded-md border bg-background p-2"
                  aria-label="Delivery owner"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                >
                  <option value="">Choose a buyer</option>
                  {query.data.choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.code}
                    </option>
                  ))}
                </select>
                <Button
                  disabled={!next || next === current?.id || save.isPending || save.isError}
                  onClick={() => save.mutate()}
                >
                  Assign buyer
                </Button>
                {save.error && <p role="alert">{save.error.message}</p>}
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
