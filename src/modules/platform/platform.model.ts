import { z } from "zod";
const required = (max: number) => z.string().trim().min(1).max(max);
export const signIn = z.strictObject({
  username: required(100),
  password: z.string().min(1).max(256),
  code: z.string().regex(/^\d{6}$/),
});
const password = z
  .string()
  .min(12)
  .max(256)
  .refine((v) => v.trim().length >= 12);
export const provision = z.strictObject({
  name: required(200),
  slug: required(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  username: required(80),
  password,
});
export const lifecycle = z.enum(["PENDING", "ACTIVE", "SUSPENDED"]);
export const patch = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("status"),
    status: z.enum(["ACTIVE", "SUSPENDED"]),
    reason: required(300),
  }),
  z.strictObject({ action: z.literal("revoke"), reason: required(300) }),
  z.strictObject({
    action: z.literal("reset"),
    employee: z.string().regex(/^[1-9]\d{0,17}$/),
    password,
    reason: required(300),
  }),
  z.strictObject({
    action: z.literal("correct"),
    name: required(200),
    reason: required(300),
  }),
]);
export const setup = z.strictObject({
  name: required(200),
  legalName: required(240),
  pan: required(40),
  vat: z.string().trim().max(50).default(""),
  address: required(300),
  phone: required(30),
  email: z.email().max(254),
  branch: required(160),
});
