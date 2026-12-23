import { originalIntake } from "@/lib/intake-policy";
import { useIntakePolicy } from "./useIntakePolicy";
import type { ComponentProps } from "react";
import { EnquiryDialog } from "./SalesIntakeDialogs";
import { Button } from "@/components/ui/button";

export function SalesEnquiryWithSettings({ actor, ...props }: ComponentProps<typeof EnquiryDialog> & { actor?: string }) {
  const demoActor = actor?.startsWith("user-") ? actor : undefined;
  const { policy, failed, retry } = useIntakePolicy(actor, props.open && !demoActor);
  if (!props.open) return null;
  if (demoActor) return <EnquiryDialog {...props} demoActor={demoActor} policy={originalIntake} />;
  return <EnquiryDialog {...props} policy={policy} policyUnavailable={!policy}
    retryPolicy={failed ? <Button type="button" variant="link" onClick={retry}>Retry intake settings</Button> : null} />;
}
