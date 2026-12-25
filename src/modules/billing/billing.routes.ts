import { mutation } from "@/modules/auth/mutation";
import { Elysia } from "elysia";
import { z } from "zod";
import { access, Denied, permitted } from "../auth/auth.service";
import { checkoutBody, paymentBody } from "./billing.model";
import { checkout, bills, lookup, pay } from "./billing.service";
export const billingRoutes = new Elysia()
  .post(
    "/checkout",
    async ({ headers, body, status }) =>
      (await mutation(
        headers.authorization,
        "serve",
        "checkout",
        async (tx, a) => {
          if (body.discount !== "0.00" && !permitted(a, "receipts"))
            throw new Denied();
          return checkout(tx, a, body.order, body.discount);
        },
      )) ?? status(401, "Sign in again"),
    { body: checkoutBody },
  )
  .get(
    "/bills",
    async ({ headers, query, status }) =>
      (await access(headers.authorization, "receipts", (tx, a) =>
        bills(tx, a, query.paid === "true", query.offset ?? 0),
      )) ?? status(401, "Sign in again"),
    {
      query: z.object({
        paid: z.enum(["true", "false"]).optional(),
        offset: z.coerce.number().int().min(0).max(100000).optional(),
      }),
    },
  )
  .post(
    "/payments",
    async ({ headers, body, status }) =>
      (await mutation(headers.authorization, "receipts", "payments", (tx, a) =>
        pay(tx, a, body),
      )) ?? status(401, "Sign in again"),
    { body: paymentBody },
  )
  .get(
    "/payments/:request",
    async ({ headers, params, status }) =>
      (await access(headers.authorization, "receipts", async (tx, a) => {
        const found = await lookup(tx, a, params.request);
        if (!found) return status(404, "No payment recorded");
        const { fingerprint, ...data } = found;
        return data;
      })) ?? status(401, "Sign in again"),
    { params: z.object({ request: z.uuid() }) },
  );
