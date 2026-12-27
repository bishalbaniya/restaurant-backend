import { sql } from "@/infrastructure/database/database.client";
import { digest, verify, encode } from "@/shared/security/password";
import type { credentials, passwordChange } from "./auth.model";
import { randomBytes } from "node:crypto";
import type { z } from "zod";
import type { TransactionSql } from "postgres";

export type Actor = {
  employee: string;
  owner: boolean;
  actor: number;
  restaurant: string;
  branch: string | null;
  name: string;
  slug: string;
  pan: string;
  logo: string;
  qr: string;
  color: string;
  location: string | null;
  role: string;
  status: string;
  setup: boolean;
  temporary: boolean;
  version: number;
  username: string;
};
const roles: Record<string, string[]> = {
  configure: ["admin", "manager"],
  notices: ["manager", "kitchen", "waiter", "cashier"],
  kitchen: ["kitchen", "manager", "admin"],
  serve: ["waiter", "cashier", "manager", "admin"],
  receipts: ["cashier", "manager", "admin"],
  staff: ["admin"],
  manage: ["admin"],
  setup: ["admin"],
};
export function permitted(a: Actor, action: string) {
  if (action === "account") return true;
  if (a.temporary || !roles[action]?.includes(a.role)) return false;
  return action === "setup" || (a.setup && a.status === "ACTIVE" && !!a.branch);
}
const fields = sql`(p.role='admin' and p.branch_id is null) owner,p.id employee,u.id actor,p.restaurant_id restaurant,b.id branch,r.name,(select slug from workspaces where restaurant_id=r.id) slug,r.pan,r.logo_url logo,r.qr_url qr,r.primary_color color,b.name location,p.role,r.status,
 r.setup_complete setup,p.must_change_password temporary,p.auth_version version,l.username`;
const joins = (
  session = false,
) => sql`join accounts_employeeprofile p on p.id=l.employee_id and p.restaurant_id=l.restaurant_id
 join auth_user u on u.id=p.user_id join restaurants_restaurant r on r.id=p.restaurant_id
 left join restaurants_branch b on b.restaurant_id=r.id and b.is_active and b.id=coalesce(p.branch_id,
 case when p.role='admin' then coalesce(${session ? sql`s.selected_branch` : sql`null`},p.preferred_branch_id,(select min(id) from restaurants_branch where restaurant_id=r.id and is_active)) end)`;
const allowed = sql`u.is_active and not u.is_superuser and r.status<>'SUSPENDED' and
 (b.id is not null or (p.role='admin' and p.branch_id is null)) and
 (p.role='admin' or (r.status='ACTIVE' and r.setup_complete))`;
const tokens = () => ({
  token: randomBytes(32).toString("hex"),
  refresh: randomBytes(32).toString("hex"),
  expires: Date.now() + 900000,
});
function profile(a: Actor) {
  return {
    employee: a.employee,
    owner: a.owner,
    restaurant: a.name,
    slug: a.slug,
    pan: a.pan,
    logo: a.logo,
    qr: a.qr,
    color: a.color,
    restaurantId: a.restaurant,
    branch: a.location,
    branchId: a.branch,
    role: a.role,
    username: a.username,
    status: a.status,
    setup: a.setup,
    temporary: a.temporary,
  };
}
export async function login(
  input: z.infer<typeof credentials>,
  device: "Browser" | "Android" = "Android",
) {
  // Resolve the restaurant before looking up staff. Shared usernames must never
  // decide which workspace an ambiguous display name belongs to.
  const restaurant = input.restaurant.trim().replace(/\s+/g, " ");
  const [candidate] =
    await sql`select u.password,p.id,p.auth_version from staff_logins l ${joins()} where l.restaurant_id=(
 select min(w.restaurant_id) from workspaces w join restaurants_restaurant business on business.id=w.restaurant_id
 where lower(regexp_replace(trim(business.name),'[[:space:]]+',' ','g'))=lower(${restaurant}) or w.slug=lower(${restaurant})
 having count(*)=1
 ) and lower(l.username)=lower(${input.username}) and ${allowed}`;
  if (!(await verify(input.password, candidate?.password)) || !candidate)
    return null;
  return sql.begin(async (tx) => {
    const [a] = await tx<
      Actor[]
    >`select ${fields} from staff_logins l ${joins()} where p.id=${candidate.id} and u.password=${candidate.password} and p.auth_version=${candidate.auth_version} and ${allowed} for share of p,u,r,l`;
    if (!a) return null;
    const keys = tokens();
    await tx`insert into staff_sessions(employee_id,digest,refresh_digest,auth_version,expires,refresh_expires,device)
 values(${a.employee},${digest(keys.token)},${digest(keys.refresh)},${a.version},${new Date(keys.expires).toISOString()},now()+interval '7 days',${device})`;
    return { ...profile(a), ...keys };
  });
}
export async function rotate(refresh: string) {
  return sql.begin(async (tx) => {
    const [a] = await tx<
      (Actor & { id: string })[]
    >`select ${fields},s.id from staff_sessions s join staff_logins l on l.employee_id=s.employee_id ${joins(true)}
 where s.refresh_digest=${digest(refresh)} and s.refresh_expires>now() and s.auth_version=p.auth_version and ${allowed}
 for update of s for share of p,u,r,l`;
    if (!a) return null;
    const keys = tokens();
    await tx`update staff_sessions set digest=${digest(keys.token)},refresh_digest=${digest(keys.refresh)},expires=least(refresh_expires,${new Date(keys.expires).toISOString()}) where id=${a.id}`;
    return { ...profile(a), ...keys };
  });
}
export function bearer(header?: string) {
  return digest(header?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ?? "");
}
export class Denied extends Error {}
export function access<T>(
  header: string | undefined,
  action: string,
  run: (tx: TransactionSql, a: Actor) => Promise<T>,
) {
  return sql.begin(async (tx) => {
    if (action === "manage")
      await tx`select r.id from restaurants_restaurant r join staff_logins l on l.restaurant_id=r.id join staff_sessions s on s.employee_id=l.employee_id where s.digest=${bearer(header)} and s.expires>now() for update of r`;
    const [a] = await tx<
      Actor[]
    >`select ${fields} from staff_sessions s join staff_logins l on l.employee_id=s.employee_id ${joins(true)}
 where s.digest=${bearer(header)} and s.expires>now() and s.auth_version=p.auth_version and ${allowed}
 ${action === "setup" ? sql`for update of r for share of s,p,u,l` : sql`for share of s,p,u,r,l`}`;
    if (!a) return null;
    if (!permitted(a, action)) throw new Denied();
    return run(tx, a);
  });
}
export async function changePassword(
  header: string | undefined,
  input: z.infer<typeof passwordChange>,
) {
  const candidate = await access(
    header,
    "account",
    async (tx, a) =>
      (await tx`select password from auth_user where id=${a.actor}`)[0]
        .password as string,
  );
  if (!candidate || !(await verify(input.current, candidate))) return null;
  const encoded = await encode(input.password);
  return access(header, "account", async (tx, a) => {
    const updated =
      await tx`update auth_user set password=${encoded} where id=${a.actor} and password=${candidate} returning id`;
    if (!updated.length) throw new Denied();
    await tx`update accounts_employeeprofile set auth_version=auth_version+1,must_change_password=false,updated_at=now() where id=${a.employee}`;
    await tx`delete from staff_sessions where employee_id=${a.employee}`;
    await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'password.change','accounts.EmployeeProfile',${a.employee},'{}',now())`;
    return { ok: true };
  });
}
export const account = (header?: string) =>
  access(header, "account", async (_, a) => profile(a));
