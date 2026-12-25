import { z } from "zod";
export const credentials = z.strictObject({
  restaurant: z.string().trim().toLowerCase().min(1).max(100),
  username: z.string().trim().min(1).max(150),
  password: z.string().min(1).max(256),
});
export const passwordChange = z
  .strictObject({
    current: z.string().min(1).max(256),
    password: z.string().min(12).max(256),
  })
  .refine((v) => v.password !== v.current && v.password.trim().length >= 12);
export const refreshBody = z.strictObject({
  refresh: z.string().regex(/^[0-9a-f]{64}$/),
});
