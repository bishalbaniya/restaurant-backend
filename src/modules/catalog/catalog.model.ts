import { z } from "zod";
import { id } from "../orders/order.model";
const name = z.string().trim().min(1).max(200),
  price = z.string().regex(/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/),
  station = z.string().trim().min(1).max(20);
const edit = { id: id.optional(), revision: z.string().max(80).optional() };
const current = { id, revision: z.string().max(80) };
const category = { name, position: z.int().nonnegative().max(99999) };
const dish = {
  category: id,
  name,
  price,
  description: z.string().trim().max(1200),
  station,
  available: z.boolean(),
};
const override = {
  price: price.nullable(),
  station: z.string().trim().max(20),
  available: z.boolean(),
};
const option = z.strictObject({ name, price });
const group = {
  name,
  required: z.boolean(),
  max: z.int().positive().max(25),
  options: z.array(option).min(1).max(25),
};
export const catalogData = z.object({
  categories: z.array(z.object({ ...current, ...category })),
  items: z.array(
    z.object({
      ...current,
      ...dish,
      local: z.object(override),
      groups: z.array(z.object({ id, ...group })),
    }),
  ),
  more: z.boolean(),
});
export const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("category"), ...edit, ...category }),
  z.strictObject({ action: z.literal("dish"), ...edit, ...dish }),
  z.strictObject({ action: z.literal("local"), ...current, ...override }),
  z.strictObject({ action: z.literal("archive"), ...current }),
  z.strictObject({ action: z.literal("group"), ...current, ...group }),
  z.strictObject({ action: z.literal("removeGroup"), ...current, group: id }),
]);
