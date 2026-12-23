import { z } from "zod";
const days = z.number().int().nonnegative().nullish();
const optionalText = z.string().trim().nullish();
export const quotationInput = z
  .object({
    requestKey: z.string().uuid(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Enter the three-letter quote currency."),
    rfqId: z.string().uuid(),
    vendorId: z.string().uuid(),
    quotedAt: z.string().date().nullish(),
    validUntil: z.string().date().nullish(),
    leadTimeDays: days,
    paymentTerms: optionalText,
    items: z
      .array(
        z
          .object({
            component_id: z.string().uuid().nullish(),
            mpn: optionalText,
            description: optionalText,
            quantity: z.number().finite().positive("Enter a positive quantity."),
            unit_price: z.number().finite().nonnegative("Enter a non-negative unit price."),
            moq: z.number().finite().positive().nullish(),
            lead_time_days: days,
            notes: optionalText,
          })
          .strict()
          .refine(
            (item) => Boolean(item.component_id || item.mpn || item.description),
            "Enter a part number or description for each item.",
          ),
      )
      .min(1),
  })
  .strict()
  .refine(
    (q) => !q.quotedAt || !q.validUntil || q.validUntil >= q.quotedAt,
    "Validity cannot end before the quotation date.",
  );
export function canQuote(status: string) {
  return (
    Boolean(status) &&
    ![
      "CLOSED",
      "CANCELLED",
      "REJECTED",
      "EXPIRED",
      "AWARDED",
      "REVOKED",
      "WITHDRAWN",
      "DECLINED",
      "CANCELED",
    ].includes(status)
  );
}
