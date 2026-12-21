import { useEffect, useState } from "react";
import { type IntakePolicy, originalIntake, policySchema } from "@/lib/intake-policy";
import { supabase } from "@/integrations/supabase/client";

export function useIntakePolicy(actor: string | undefined, open: boolean) {
  const [policy, setPolicy] = useState<IntakePolicy>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setPolicy(undefined);
    if (!actor || !open) return;
    async function read() {
      const { data, error } = await supabase.rpc("sales_intake_settings" as never, { p_action: "effective" } as never);
      // Existing installations without the settings RPC retain their original navigation.
      if (error && error.code !== "PGRST202") throw error;
      const result = policySchema.parse(error ? originalIntake : data);
      if (!cancelled) setPolicy(result);
    }
    void read().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [actor, open, attempt]);
  return { policy, failed, retry: () => retry((n) => n + 1) };
}
