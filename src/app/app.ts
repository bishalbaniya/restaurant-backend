import { catalogRoutes } from "@/modules/catalog/catalog.routes";
import { layoutRoutes } from "@/modules/layout/layout.routes";
import { settingsRoutes } from "@/modules/settings/settings.routes";
import { dining } from "@/modules/team/dining";
import { notices } from "@/modules/notices/notices.routes";
import { browserRoutes } from "@/modules/auth/browser.routes";
import { teamRoutes } from "@/modules/team/team.routes";
import { platformRoutes } from "@/modules/platform/platform.routes";
import { limited } from "@/modules/platform/platform.auth";
import { mutation } from "@/modules/auth/mutation";
import { live } from "@/infrastructure/realtime/events";
import { billingRoutes } from "@/modules/billing/billing.routes";
import { serviceRoutes } from "@/modules/orders/order.routes";
import { Conflict } from "@/modules/orders/order.model";
import { Elysia } from "elysia";
import { z } from "zod";
import {
  access,
  login,
  rotate,
  changePassword,
  Denied,
  account,
  bearer,
} from "@/modules/auth/auth.service";
import {
  credentials,
  refreshBody,
  passwordChange,
} from "@/modules/auth/auth.model";

import { sql } from "@/infrastructure/database/database.client";
import { tickets, advance } from "@/modules/kitchen/kitchen.repository";
export const app = new Elysia({ prefix: "/api/v2" })
  .onRequest(({ set }) => {
    set.headers["cache-control"] = "no-store";
  })
  .onError(({ code, status, error }) =>
    error instanceof Conflict
      ? status(409, error.message)
      : error instanceof Denied
        ? status(403, "Access denied")
        : code === "NOT_FOUND"
          ? status(404, "Not found")
          : code === "VALIDATION" || code === "PARSE"
            ? status(400, "Invalid request")
            : status(500, "Request failed"),
  )
  .get("/health", async () => {
    await sql`select 1`;
    return { ready: true };
  })
  .use(live)
  .use(platformRoutes)
  .use(browserRoutes)
  .use(teamRoutes)
  .use(settingsRoutes)
  .use(layoutRoutes)
  .use(catalogRoutes)
  .use(dining)
  .use(notices)
  .use(serviceRoutes)
  .use(billingRoutes)
  .post(
    "/session",
    async ({ body, status, server, request }) => {
      const ip = server?.requestIP(request)?.address ?? "local";
      if (await limited("staff:" + ip, 30))
        return status(429, "Try again later");
      return (await login(body)) ?? status(401, "Sign-in failed");
    },
    { body: credentials },
  )
  .get(
    "/account",
    async ({ headers, status }) =>
      (await account(headers.authorization)) ?? status(401, "Sign in again"),
  )
  .post(
    "/session/refresh",
    async ({ body, status }) =>
      (await rotate(body.refresh)) ?? status(401, "Sign in again"),
    { body: refreshBody },
  )
  .post(
    "/account/password",
    async ({ body, headers, status }) =>
      (await changePassword(headers.authorization, body)) ??
      status(401, "Check credentials"),
    { body: passwordChange },
  )
  .get(
    "/account/devices",
    async ({ headers, status }) =>
      (await access(
        headers.authorization,
        "account",
        async (tx, a) =>
          await tx`select id,device,created,refresh_expires expires,digest=${bearer(headers.authorization)} current from staff_sessions where employee_id=${a.employee} and auth_version=${a.version} and refresh_expires>now() order by created desc`,
      )) ?? status(401, "Sign in again"),
  )
  .delete(
    "/account/devices/:id",
    async ({ params, headers, status }) =>
      (await access(headers.authorization, "account", async (tx, a) => {
        await tx`delete from staff_sessions where id=${params.id} and employee_id=${a.employee}`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { params: z.object({ id: z.uuid() }) },
  )
  .delete("/session", async ({ headers }) => {
    await sql`delete from staff_sessions where digest=${bearer(headers.authorization)}`;
    return { ok: true };
  })
  .get(
    "/kitchen",
    async ({ headers, status }) =>
      (await access(headers.authorization, "kitchen", (tx, a) =>
        tickets(tx, a.branch!),
      )) ?? status(401, "Sign in again"),
  )
  .post(
    "/kitchen",
    async ({ headers, body, status }) =>
      (await mutation(
        headers.authorization,
        "kitchen",
        "kitchen",
        async (tx, a) => {
          if (
            !(await advance(
              tx,
              a.branch!,
              String(a.actor),
              a.restaurant,
              body.ids,
              body.status,
            ))
          )
            throw new Conflict("Kitchen list changed. Refresh and try again.");
          return { ok: true };
        },
      )) ?? status(401, "Sign in again"),
    {
      body: z.strictObject({
        ids: z
          .array(z.string().regex(/^[1-9]\d{0,17}$/))
          .min(1)
          .max(500),
        status: z.enum(["preparing", "ready"]),
      }),
    },
  )
  .post(
    "/kitchen/:id",
    async ({ headers, body, params, status }) => {
      const result = await mutation(
        headers.authorization,
        "kitchen",
        "kitchen",
        (tx, a) =>
          advance(
            tx,
            a.branch!,
            String(a.actor),
            a.restaurant,
            params.id,
            body.status,
          ),
      );
      return result === null
        ? status(401, "Sign in again")
        : result
          ? { ok: true }
          : status(409, "Ticket unavailable");
    },
    {
      params: z.object({ id: z.string().regex(/^[1-9]\d{0,17}$/) }),
      body: z.strictObject({ status: z.enum(["preparing", "ready"]) }),
    },
  );
