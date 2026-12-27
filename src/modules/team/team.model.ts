import { z } from "zod";
import { id } from "../orders/order.model";
const username = z.string().trim().min(1).max(80);
const password = z
  .string()
  .max(256)
  .refine((v) => v.trim().length >= 8);
const member = {
  username,
  role: z.enum(["admin", "manager", "waiter", "kitchen", "cashier"]),
  branch: id.nullable(),
};
export const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("self"),
    username,
    current: z.string().min(1).max(256),
    password: password.optional(),
  }),
  z.strictObject({
    action: z.literal("create"),
    ...member,
    direct: z.boolean().optional(),
    password,
  }),
  z.strictObject({
    action: z.literal("edit"),
    ...member,
    id,
    active: z.boolean(),
    version: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal("reset"),
    direct: z.boolean().optional(),
    id,
    password,
    version: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal("revoke"),
    id,
    version: z.int().positive(),
  }),
  z.strictObject({
    action: z.literal("branch"),
    id: id.optional(),
    revision: z.string().max(64).optional(),
    name: z.string().trim().min(1).max(200),
    address: z.string().trim().max(300),
    phone: z.string().trim().max(30),
  }),
]);
export type Command = z.infer<typeof command>;
