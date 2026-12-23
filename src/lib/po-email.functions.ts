import { dispatchAllowed } from "./po-release";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { renderPoHtml } from "@/lib/po-html";
import type { PurchaseOrder } from "@/lib/procurement";

export interface SendPoEmailInput {
  po_id: string;
  previous: string | null;
  manual?: boolean;
  to: string;
  cc?: string | null;
  message?: string | null;
}

export interface SendPoEmailResult {
  /** true when the e-mail actually left through the mail provider */
  sent: boolean;
  recordPending?: boolean;
  subject: string;
  html: string;
  to: string;
  cc: string[];
  po_number: string;
  /** why it could not be sent, when sent === false */
  reason?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseList(v: string | null | undefined): string[] {
  return (v ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export const sendPoEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: SendPoEmailInput) => {
    if (!input?.po_id) throw new Error("Purchase order is required");
    if (!EMAIL_RE.test((input.to ?? "").trim()))
      throw new Error("A valid vendor e-mail address is required");
    for (const c of parseList(input.cc)) {
      if (!EMAIL_RE.test(c)) throw new Error(`${c} is not a valid e-mail address`);
    }
    return input;
  })
  .handler(async ({ data, context }): Promise<SendPoEmailResult> => {
    const { supabase } = context;
    const permission = await supabase.rpc("has_permission", {
      _user_id: context.userId,
      _permission_key: "procurement.edit",
    });
    if (permission.error || permission.data !== true)
      throw new Error("Purchase edit permission required.");
    const { data: po, error } = await supabase
      .from("purchase_orders")
      .select(
        "*, vendor:vendors(*), items:purchase_order_items(*, component:components(id,name,part_number,manufacturer))",
      )
      .eq("id", data.po_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!po) throw new Error("Purchase order not found");

    const order = po as unknown as PurchaseOrder;
    if (!dispatchAllowed(order))
      throw new Error("Purchase order unavailable for dispatch. Check release status.");
    if ((order.sent_at ?? null) !== data.previous)
      throw new Error("Dispatch record changed. Refresh before sending.");
    const to = data.to.trim();
    const cc = parseList(data.cc);
    const subject = `Purchase Order ${order.po_number} — PartsBench`;
    const html = renderPoHtml(order, { message: data.message ?? null });

    const lovableKey = process.env["LOVABLE_API_KEY"];
    const resendKey = process.env["RESEND_API_KEY"];

    if (!data.manual && (!lovableKey || !resendKey)) {
      return {
        sent: false,
        subject,
        html,
        to,
        cc,
        po_number: order.po_number,
        reason: "no_mail_provider",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as (
      name: "record_purchase_dispatch",
      args: Record<string, string | null>,
    ) => Promise<{ data: string | null; error: { code: string } | null }>;
    const record = async (action: string, attempt: string | null = null) => {
      const result = await rpc("record_purchase_dispatch", {
        p_actor: context.userId,
        p_po: order.id,
        p_address: to,
        p_previous: data.previous,
        p_action: action,
        p_attempt: attempt,
      });
      if (result.error?.code === "PGRST202")
        throw new Error("PO dispatch awaits backend activation. No email requested.");
      if (result.error || !result.data || (attempt && result.data !== attempt))
        throw new Error("Check for a pending dispatch or changed order before retrying.");
      return result.data;
    };
    const attempt = await record(data.manual ? "MANUAL" : "RESERVE");
    if (!data.manual) {
      let response: Response;
      try {
        response = await fetch("https://connector-gateway.lovable.dev/resend/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${lovableKey}`,
            "X-Connection-Api-Key": resendKey!,
          },
          body: JSON.stringify({
            from: "PartsBench Purchase <onboarding@resend.dev>",
            to: [to],
            ...(cc.length ? { cc } : {}),
            subject,
            html,
          }),
        });
      } catch {
        throw new Error("Delivery uncertain. Verify the provider record before retrying.");
      }
      if (!response.ok) {
        if (response.status >= 500 || response.status === 408)
          throw new Error("Delivery uncertain. Verify the provider record before retrying.");
        await record("REFUSED", attempt);
        return {
          sent: false,
          subject,
          html,
          to,
          cc,
          po_number: order.po_number,
          reason: "Mail request rejected (" + response.status + ")",
        };
      }
    }
    try {
      if (!data.manual) await record("ACCEPTED", attempt);
      const saved = await supabase
        .from("purchase_orders")
        .select("sent_to,sent_at")
        .eq("id", data.po_id)
        .single();
      if (
        saved.error ||
        !saved.data?.sent_at ||
        saved.data.sent_to !== to ||
        saved.data.sent_at === order.sent_at
      )
        throw new Error();
    } catch {
      return { sent: true, recordPending: true, subject, html, to, cc, po_number: order.po_number };
    }

    return { sent: true, subject, html, to, cc, po_number: order.po_number };
  });
