import { TOTP } from "otpauth";
import { sql } from "@/infrastructure/database/database.client";
import { digest } from "@/shared/security/password";
import { randomBytes } from "node:crypto";
import type { TransactionSql } from "postgres";
import type { z } from "zod";
import type { signIn } from "./platform.model";
export async function limited(key: string, max: number) {
  const [row] =
    await sql`insert into login_attempts(key,count,started) values(${digest(key)},1,now())
 on conflict(key) do update set count=case when login_attempts.started<=now()-interval '1 minute' then 1 else login_attempts.count+1 end,
 started=case when login_attempts.started<=now()-interval '1 minute' then now() else login_attempts.started end returning count`;
  return row.count > max;
}
function config() {
  const {
    PLATFORM_USER: user,
    PLATFORM_HASH: hash,
    PLATFORM_TOTP: secret,
    PLATFORM_ORIGIN: origin,
  } = process.env;
  if (
    !user ||
    !hash ||
    !secret ||
    !origin ||
    !hash.startsWith("$argon2id$") ||
    secret.length < 32
  )
    return;
  if (
    !origin.startsWith("https://") &&
    !(
      process.env.NODE_ENV !== "production" &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
    )
  )
    return;
  return {
    user,
    hash,
    secret,
    origin,
    version: digest(JSON.stringify([user, hash, secret, origin])),
  };
}
export async function authenticate(
  origin: string | undefined,
  input: z.infer<typeof signIn>,
) {
  const c = config();
  if (
    !c ||
    origin !== c.origin ||
    !(await Bun.password.verify(input.password, c.hash)) ||
    input.username !== c.user
  )
    return;
  const timestamp = Date.now();
  const delta = new TOTP({ secret: c.secret }).validate({
    token: input.code,
    window: 1,
    timestamp,
  });
  if (delta === null) return;
  const step = Math.floor(timestamp / 30000) + delta;
  return sql.begin(async (tx) => {
    const rows =
      await tx`insert into platform_operators(username,last_step) values(${c.user},${step}) on conflict(username) do update set last_step=excluded.last_step where platform_operators.last_step<excluded.last_step returning username`;
    if (!rows.length) return null;
    const token = randomBytes(32).toString("hex");
    await tx`delete from platform_sessions where created<now()-interval '30 minutes'`;
    await tx`insert into platform_sessions(digest,username,version) values(${digest(token)},${c.user},${c.version})`;
    await tx`insert into platform_audit(username,action,reason) values(${c.user},'login','')`;
    return token;
  });
}
export function operator<T>(
  request: Request,
  run: (tx: TransactionSql, user: string, key: string) => Promise<T>,
) {
  const c = config();
  const token = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)baresto_platform=([0-9a-f]{64})(?:;|$)/)?.[1];
  if (
    !c ||
    !token ||
    (request.method !== "GET" && request.headers.get("origin") !== c.origin)
  )
    return null;
  const key = digest(token);
  return sql.begin(async (tx) => {
    const [session] =
      await tx`select username from platform_sessions where digest=${key} and username=${c.user} and version=${c.version} and created>now()-interval '30 minutes' for share`;
    if (!session) return null;
    return run(tx, c.user, key);
  });
}
