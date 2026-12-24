import { useState, useRef } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { policySchema } from "@/lib/intake-policy";
import { clientRequirementIntakeSchema } from "@/lib/client-requirement-intake";

const scopeSchema = z.object({
  customerIds: z.tuple([z.string().uuid()]),
  opportunityIds: z.tuple([z.string().uuid()]),
});
const bodySchema = z.object({
  title: z.string().max(240),
  customerReference: z.string().max(240),
  description: z.string().max(12000),
  generated: z.string().max(12000),
  rows: clientRequirementIntakeSchema.shape.guidedParameters.unwrap(),
  policy: policySchema,
});
export type IntakeDraft = z.infer<typeof bodySchema>;
export function draftSnapshot(
  value: Omit<IntakeDraft, "policy"> & { policy: IntakeDraft["policy"] | null },
) {
  return JSON.stringify([
    value.title,
    value.customerReference,
    value.description,
    value.generated,
    value.rows.map((row) => [row.id, row.value]),
    value.policy?.revision,
    value.policy?.groups,
  ]);
}
const resultSchema = z.object({ revision: z.number().int().positive(), body: bodySchema });
export function PrivateDraft({
  scope,
  body,
  restore,
  onVerified,
  disabled,
  setWorking,
}: {
  scope: unknown;
  body: IntakeDraft;
  onVerified?: (value: IntakeDraft) => void;
  restore: (value: IntakeDraft) => void;
  disabled: boolean;
  setWorking: (value: boolean) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [verified, setVerified] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const parsed = scopeSchema.safeParse(scope);
  if (!parsed.success) return null;
  const { customerIds, opportunityIds } = parsed.data;
  const hasInput = !!(
    body.title.trim() ||
    body.customerReference.trim() ||
    body.description.trim() ||
    body.rows.length
  );
  async function transfer(save: boolean) {
    if (disabled || busy.current) return;
    if (
      !save &&
      hasInput &&
      !window.confirm("Replace your current form with your saved private draft?")
    )
      return;
    const payload = bodySchema.safeParse(body);
    if (save && !payload.success) {
      setMessage("Check field lengths and selected parameter values before saving.");
      return;
    }
    busy.current = true;
    setWorking(true);
    setMessage(save ? "Saving…" : "Loading…");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const db = supabase as unknown as {
        rpc(
          name: "private_intake_draft",
          args: Record<string, unknown>,
        ): PromiseLike<{ data: unknown; error: { code: string } | null }>;
      };
      const { data, error } = await db.rpc("private_intake_draft", {
        p_customer: customerIds[0],
        p_opportunity: opportunityIds[0],
        ...(save && payload.success ? { p_expected: revision, p_body: payload.data } : {}),
      });
      if (error?.code === "40001") {
        setMessage("A saved draft already exists or changed. Resume it before saving again.");
        return;
      }
      if (error) throw error;
      if (!save && z.object({ revision: z.literal(0), body: z.null() }).safeParse(data).success) {
        setMessage("No saved draft for this enquiry.");
        return;
      }
      const result = resultSchema.parse(data);
      if (save) {
        if (
          !payload.success ||
          revision + 1 !== result.revision ||
          JSON.stringify(payload.data) !== JSON.stringify(result.body)
        )
          throw new Error();
      } else restore(result.body);
      setVerified(draftSnapshot(result.body));
      onVerified?.(result.body);
      setRevision(result.revision);
      setMessage(
        (save ? "Saved" : "Resumed") +
          " private draft " +
          result.revision +
          ". Nothing submitted to Sales.",
      );
    } catch {
      setMessage("Draft transfer unconfirmed. Your form is unchanged. Check access and retry.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={disabled || !hasInput}
          variant="outline"
          onClick={() => void transfer(true)}
        >
          Save private draft
        </Button>
        <Button
          type="button"
          disabled={disabled}
          variant="outline"
          onClick={() => void transfer(false)}
        >
          Resume saved draft
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        One private draft per enquiry. Saving replaces the version you last saved or resumed.
      </p>
      {message && (
        <p role="status" className="text-sm">
          {verified &&
          /^(Saved|Resumed) private draft /.test(message) &&
          verified !== draftSnapshot(body)
            ? "Unsaved changes since private draft " + revision + ". Save again before leaving."
            : message}
        </p>
      )}
    </div>
  );
}
