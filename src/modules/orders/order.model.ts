import { z } from "zod";
export const id = z.string().regex(/^[1-9]\d{0,17}$/);
export const orderBody = z
  .strictObject({
    requestId: z.uuid(),
    kind: z.enum(["dine_in", "takeaway", "delivery"]),
    customer: z.string().trim().min(1).max(80).optional(),
    table: id.optional(),
    session: id.nullable().optional(),
    priority: z.boolean().default(false),
    notes: z.string().trim().max(400).default(""),
    items: z
      .array(
        z.strictObject({
          dish: id,
          quantity: z.int().min(1).max(99),
          notes: z.string().trim().max(300).default(""),
          options: z.array(id).max(25).default([]),
          price: z.string().regex(/^\d{1,8}\.\d{2}$/),
        }),
      )
      .min(1)
      .max(60),
  })
  .refine((v) =>
    v.kind === "dine_in"
      ? !!v.table && v.session !== undefined
      : !v.table && v.session === undefined,
  );
export type Draft = z.infer<typeof orderBody>;
export class Conflict extends Error {}
