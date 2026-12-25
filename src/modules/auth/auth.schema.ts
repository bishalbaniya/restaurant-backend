import {
  pgTable,
  bigint,
  text,
  uuid,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
const id = (name: string) => bigint(name, { mode: "bigint" }).notNull();
export const workspaces = pgTable("workspaces", {
  restaurant: id("restaurant_id").primaryKey(),
  slug: text().notNull().unique(),
});
export const logins = pgTable(
  "staff_logins",
  {
    employee: id("employee_id").primaryKey(),
    restaurant: id("restaurant_id").references(() => workspaces.restaurant),
    username: text().notNull(),
  },
  (t) => [
    uniqueIndex("workspace_username").on(
      t.restaurant,
      sql`lower(${t.username})`,
    ),
  ],
);
export const sessions = pgTable(
  "staff_sessions",
  {
    id: uuid().defaultRandom().primaryKey(),
    selectedBranch: bigint("selected_branch", { mode: "bigint" }),
    tenant: bigint("tenant_id", { mode: "bigint" }),
    employee: id("employee_id").references(() => logins.employee),
    digest: text().notNull().unique(),
    version: id("auth_version"),
    expires: timestamp({ withTimezone: true }).notNull(),
    refresh: text("refresh_digest").unique(),
    refreshExpires: timestamp("refresh_expires", { withTimezone: true }),
    device: text().notNull().default("Android"),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("session_owner").on(t.employee)],
);
