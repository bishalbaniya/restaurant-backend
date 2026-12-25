import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
if (!process.env.DATABASE_URL?.startsWith("postgres"))
  throw Error("PostgreSQL DATABASE_URL required");
export const sql = postgres(process.env.DATABASE_URL, {
  max: 10,
  idle_timeout: 20,
});
export const db = drizzle(sql);
