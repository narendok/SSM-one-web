import { useIntakePolicy } from "./useIntakePolicy";
import type { ComponentProps } from "react";
import { EnquiryDialog } from "./SalesIntakeDialogs";
import { Button } from "@/components/ui/button";

export function SalesEnquiryWithSettings({ actor, ...props }: ComponentProps<typeof EnquiryDialog> & { actor?: string }) {
  const { policy, failed, retry } = useIntakePolicy(actor, props.open);
  return <EnquiryDialog {...props} policy={policy} policyUnavailable={!policy}
    retryPolicy={failed ? <Button type="button" variant="link" onClick={retry}>Retry intake settings</Button> : null} />;
}
