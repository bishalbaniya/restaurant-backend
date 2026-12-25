import { z } from "zod";
import { id } from "../orders/order.model";
const amount = z.string().regex(/^(0|[1-9]\d{0,7})\.\d{2}$/);
export const checkoutBody = z.strictObject({
  order: id,
  discount: amount.default("0.00"),
});
export const paymentBody = z
  .strictObject({
    bill: id,
    requestId: z.uuid(),
    amount,
    expectedBalance: amount,
    method: z.enum(["cash", "card", "online"]),
    reference: z.string().trim().max(100).default(""),
    confirmed: z.boolean().default(false),
  })
  .refine(
    (p) =>
      p.amount !== "0.00" &&
      (p.method !== "online" || (p.confirmed && !!p.reference)),
  );
export type Payment = z.infer<typeof paymentBody>;
