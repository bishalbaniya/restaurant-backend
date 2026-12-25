import { z } from "zod";
export const env = z
  .object({
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3309),
    DATABASE_URL: z
      .string()
      .url()
      .regex(/^postgres(ql)?:\/\//),
    REDIS_URL: z
      .string()
      .url()
      .regex(/^rediss?:\/\//)
      .optional(),
  })
  .parse(process.env);
