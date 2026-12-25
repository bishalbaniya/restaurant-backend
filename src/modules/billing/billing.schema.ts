import {
  bigint,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { workspaces } from "../auth/auth.schema";
const id = (name: string) => bigint(name, { mode: "bigint" }).notNull();
export const invoices = pgTable(
  "invoices",
  {
    bill: id("bill_id").primaryKey(),
    restaurant: id("restaurant_id").references(() => workspaces.restaurant),
    branch: id("branch_id"),
    number: text().notNull(),
    issued: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invoice_number").on(t.restaurant, t.number),
    uniqueIndex("branch_invoice").on(t.restaurant, t.branch, t.bill),
  ],
);
export const requests = pgTable(
  "payment_requests",
  {
    restaurant: id("restaurant_id"),
    branch: id("branch_id"),
    bill: id("bill_id"),
    request: uuid().notNull(),
    employee: id("employee_id"),
    fingerprint: text().notNull(),
  },
  (t) => [uniqueIndex("payment_request_scope").on(t.restaurant, t.request)],
);
