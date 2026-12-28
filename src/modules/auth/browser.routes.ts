import { matchesOrigin } from "@/shared/security/origin";
import { Elysia } from "elysia";
import { credentials } from "./auth.model";
import { login, rotate } from "./auth.service";
import { limited } from "../platform/platform.auth";
import { sql } from "@/infrastructure/database/database.client";
import { digest } from "@/shared/security/password";

function allowed(request: Request) {
  const origin = process.env.RESTAURANT_ORIGIN;
  return (
    !!origin &&
    matchesOrigin(origin, request.headers.get("origin")) &&
    (origin.startsWith("https://") ||
      (process.env.NODE_ENV !== "production" &&
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)))
  );
}
function refresh(request: Request) {
  return request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)baresto_refresh=([a-f0-9]{64})(?:;|$)/)?.[1];
}
function cookie(value: string) {
  return `baresto_refresh=${value}; Path=/api/v2/browser; HttpOnly; SameSite=Strict; Max-Age=${value ? 604800 : 0}${process.env.RESTAURANT_ORIGIN?.startsWith("https://") ? "; Secure" : ""}`;
}
export const browserRoutes = new Elysia()
  .post(
    "/browser/session",
    async ({ request, body, set, status, server }) => {
      if (!allowed(request)) return status(403, "Access denied");
      if (
        await limited(
          "staff:" + (server?.requestIP(request)?.address ?? "local"),
          30,
        )
      )
        return status(429, "Try later");
      const session = await login(body, "Browser");
      if (!session) return status(401, "Sign-in failed");
      const previous = refresh(request);
      if (previous)
        await sql`delete from staff_sessions where refresh_digest=${digest(previous)}`;
      const { refresh: key, ...profile } = session;
      set.headers["set-cookie"] = cookie(key);
      return profile;
    },
    { body: credentials },
  )
  .post("/browser/refresh", async ({ request, set, status }) => {
    if (!allowed(request)) return status(403, "Access denied");
    const key = refresh(request);
    const session = key && (await rotate(key));
    if (!session) return status(401, "Sign in again");
    const { refresh: next, ...profile } = session;
    set.headers["set-cookie"] = cookie(next);
    return profile;
  })
  .delete("/browser/session", async ({ request, set, status }) => {
    if (!allowed(request)) return status(403, "Access denied");
    const key = refresh(request);
    if (key)
      await sql`delete from staff_sessions where refresh_digest=${digest(key)}`;
    set.headers["set-cookie"] = cookie("");
    return { ok: true };
  });
