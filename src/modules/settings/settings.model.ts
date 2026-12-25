import { z } from "zod";
import { setup } from "../platform/platform.model";
import { id } from "../orders/order.model";
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const settings = setup.omit({ branch: true }).extend({
  branchId: id,
  revision: z.string().min(1).max(100),
  branchRevision: z.string().min(1).max(100),
  tax: z.string().regex(/^(?:[0-9]{1,2}(?:\.\d{1,2})?|100(?:\.00?)?)$/),
  hours: z
    .array(
      z.strictObject({
        day: z.int().min(0).max(6),
        open: clock,
        close: clock,
        closed: z.boolean(),
      }),
    )
    .max(7)
    .refine((rows) => new Set(rows.map((r) => r.day)).size === rows.length),
});
