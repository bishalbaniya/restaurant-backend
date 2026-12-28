import { mutation } from "@/modules/auth/mutation";
import { Elysia } from "elysia";
import { z } from "zod";
import { access } from "../auth/auth.service";
import { id, orderBody } from "./order.model";
import { menu, tables, rounds } from "./order.repository";
import { send, serve } from "./order.service";
import { seating, seatingBody } from "./seating";
export const serviceRoutes = new Elysia()
  .post(
    "/tables",
    async ({ headers, status, body }) =>
      (await mutation(headers.authorization, "serve", "orders", (tx, a) =>
        seating(tx, a, body),
      )) ?? status(401, "Sign in again"),
    { body: seatingBody },
  )
  .get(
    "/tables",
    async ({ headers, status }) =>
      (await access(headers.authorization, "serve", tables)) ??
      status(401, "Sign in again"),
  )
  .get(
    "/menu",
    async ({ headers, status, query }) =>
      (await access(headers.authorization, "serve", (tx, a) =>
        menu(tx, a, query.search ?? "", query.offset ?? 0),
      )) ?? status(401, "Sign in again"),
    {
      query: z.object({
        search: z.string().max(100).optional(),
        offset: z.coerce.number().int().min(0).max(100000).optional(),
      }),
    },
  )
  .get(
    "/orders",
    async ({ headers, status, query }) =>
      (await access(headers.authorization, "serve", (tx, a) =>
        rounds(tx, a, query.table),
      )) ?? status(401, "Sign in again"),
    { query: z.object({ table: id.optional() }) },
  )
  .post(
    "/orders",
    async ({ headers, status, body }) =>
      (await mutation(headers.authorization, "serve", "orders", (tx, a) =>
        send(tx, a, body),
      )) ?? status(401, "Sign in again"),
    { body: orderBody },
  )
  .post(
    "/items/serve",
    async ({ headers, status, body }) =>
      (await mutation(headers.authorization, "serve", "service", (tx, a) =>
        serve(tx, a, body.ids),
      )) ?? status(401, "Sign in again"),
    { body: z.strictObject({ ids: z.array(id).min(1).max(500) }) },
  )
  .post(
    "/items/:id/serve",
    async ({ headers, status, params }) =>
      (await mutation(headers.authorization, "serve", "service", (tx, a) =>
        serve(tx, a, params.id),
      )) ?? status(401, "Sign in again"),
    { params: z.object({ id }) },
  );
