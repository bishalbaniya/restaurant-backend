import {
  pgTable,
  text,
  timestamp,
  bigserial,
  bigint,
  index,
  integer,
} from "drizzle-orm/pg-core";
import { workspaces } from "../auth/auth.schema";
const created = () => timestamp({ withTimezone: true }).defaultNow().notNull();
export const operators = pgTable("platform_operators", {
  username: text().primaryKey(),
  lastStep: bigint("last_step", { mode: "number" }).notNull(),
});
export const platformSessions = pgTable("platform_sessions", {
  digest: text().primaryKey(),
  username: text()
    .notNull()
    .references(() => operators.username),
  version: text().notNull(),
  created: created(),
});
export const platformAudit = pgTable(
  "platform_audit",
  {
    id: bigserial({ mode: "bigint" }).primaryKey(),
    username: text()
      .notNull()
      .references(() => operators.username),
    action: text().notNull(),
    restaurant: bigint("restaurant_id", { mode: "bigint" }).references(
      () => workspaces.restaurant,
    ),
    reason: text().notNull(),
    created: created(),
  },
  (t) => [index("platform_activity").on(t.restaurant, t.created)],
);
export const limits = pgTable("login_attempts", {
  key: text().primaryKey(),
  count: integer().notNull(),
  started: created(),
});
