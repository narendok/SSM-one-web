import { submitSalesHandoverWithReadback } from "./sales-handover-save";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { salesFeasibilityHandoverAvailability } from "./client-requirement-intake";
import { salesHandoverInputSchema } from "./sales-handover-contract";

async function canSend(db: any) {
  const { data, error } = await db.rpc("sales_feasibility_handover_available");
  return !error && data === true;
}

export const readSalesHandoverEnquiry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ enquiryId: z.string().uuid(), customerId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    if (!(await canSend(context.supabase))) return null;
    const { data: enquiry, error } = await context.supabase
      .from("sales_enquiries")
      .select("updated_at")
      .eq("id", data.enquiryId)
      .eq("customer_id", data.customerId)
      .neq("status", "archived")
      .maybeSingle();
    if (error) throw new Error("The linked enquiry could not be verified.");
    return enquiry?.updated_at ?? null;
  });

export const submitSalesFeasibilityHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => salesHandoverInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!(await canSend(context.supabase))) {
      throw new Error(salesFeasibilityHandoverAvailability.reason);
    }
    return submitSalesHandoverWithReadback(context.supabase as any, data);
  });
