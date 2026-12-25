import { z } from "zod";
import { id } from "../orders/order.model";
const name = z.string().trim().min(1).max(100);
const revision = z.string().max(32);
const existing = { id, revision };
const edit = { id: id.optional(), revision: revision.optional() };
const floor = { name, position: z.int().min(0).max(9999) };
const unit = z.number().min(0).max(100);
const table = {
  floor: id,
  number: z.int().min(1).max(99999),
  label: z.string().trim().max(50),
  capacity: z.int().min(1).max(999),
  shape: z.enum(["rectangle", "square", "circle", "round"]),
  x: unit,
  y: unit,
  w: unit.min(5),
  h: unit.min(5),
  waiter: id.nullable(),
  status: z.enum(["free", "occupied", "reserved", "cleaning"]),
};
export const layout = z.object({
  floors: z.array(z.object({ ...existing, ...floor })),
  tables: z.array(z.object({ ...existing, ...table })),
  waiters: z.array(z.object({ id, name: z.string() })),
});
export const layoutCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("floor"), ...edit, ...floor }),
  z.strictObject({ action: z.literal("table"), ...edit, ...table }),
  z.strictObject({ action: z.literal("archiveTable"), ...existing }),
  z.strictObject({ action: z.literal("archiveFloor"), ...existing }),
]);
