import { useEffect, useState, type ComponentProps } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { EnquiryDialog } from "./SalesIntakeDialogs";
import { Button } from "@/components/ui/button";

const policySchema = z.object({
  revision: z.number().int().nonnegative(),
  groups: z.array(z.number().int().min(1).max(7)).min(1).max(7)
    .refine((ids) => ids.every((id, index) => !index || ids[index - 1] < id)),
});

export function SalesEnquiryWithSettings({ actor, ...props }: ComponentProps<typeof EnquiryDialog> & { actor?: string }) {
  const [policy, setPolicy] = useState<z.infer<typeof policySchema>>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setPolicy(undefined);
    if (!actor || !props.open) return;
    async function read() {
      const { data, error } = await supabase.rpc("sales_intake_settings" as never, { p_action: "effective" } as never);
      // Existing installations without the settings RPC retain their original navigation.
      if (error && error.code !== "PGRST202") throw error;
      const result = policySchema.parse(error ? { revision: 0, groups: [1,2,3,4,5,6,7] } : data);
      if (!cancelled) setPolicy(result);
    }
    void read().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [actor, props.open, attempt]);
  return <EnquiryDialog {...props} policy={policy} policyUnavailable={!policy}
    retryPolicy={failed ? <Button type="button" variant="link" onClick={() => retry((n) => n + 1)}>Retry intake settings</Button> : null} />;
}
