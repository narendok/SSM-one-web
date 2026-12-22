import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { readSalesRegister } from "./sales-register";

type Customer = Pick<Tables<"customers">, "id" | "legal_name" | "display_name" | "customer_code">;

export function productionCustomerLabel(customer: Customer | null, customerId?: string | null) {
  if (!customer) return customerId ? "Customer unavailable" : "—";
  return [customer.display_name?.trim() || customer.legal_name, customer.customer_code].join(" · ");
}

export function productionCustomerOptions(actor?: string, open = false) {
  return {
    queryKey: ["production_customer_options", actor],
    enabled: Boolean(actor && open),
    queryFn: async () => {
      const { data } = await readSalesRegister<Customer>((start, end) =>
        supabase
          .from("customers")
          .select("id,legal_name,display_name,customer_code", { count: "exact" })
          .order("legal_name")
          .order("id")
          .range(start, end),
      );
      return data;
    },
  };
}
