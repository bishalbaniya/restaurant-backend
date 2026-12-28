import { matchesOrigin } from "@/shared/security/origin";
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
    PLATFORM_ORIGIN: origin,
  } = process.env;
  if (!user || !hash || !origin || !hash.startsWith("$argon2id$")) return;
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
    origin,
    version: digest(JSON.stringify([user, hash, origin])),
  };
}
export async function authenticate(
  origin: string | undefined,
  input: z.infer<typeof signIn>,
) {
  const c = config();
  if (
    !c ||
    !matchesOrigin(c.origin, origin) ||
    !(await Bun.password.verify(input.password, c.hash)) ||
    input.username !== c.user
  )
    return;
  return sql.begin(async (tx) => {
    await tx`insert into platform_operators(username,last_step) values(${c.user},0) on conflict(username) do nothing`;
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
    (request.method !== "GET" &&
      !matchesOrigin(c.origin, request.headers.get("origin")))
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
