import { checkRestaurantName } from "../auth/restaurant-name";
import { createMember } from "../team/team.service";
import { Elysia } from "elysia";
import { z } from "zod";
import { authenticate, limited, operator } from "./platform.auth";
import { provision, signIn, patch, setup, lifecycle } from "./platform.model";
import { access, Denied } from "../auth/auth.service";
import { Conflict, id } from "../orders/order.model";
import { encode } from "@/shared/security/password";
const cookie = (token: string) =>
  `baresto_platform=${token}; Path=/api/v2/platform; HttpOnly; SameSite=Strict; Max-Age=${token ? 1800 : 0}${process.env.PLATFORM_ORIGIN?.startsWith("https://") ? "; Secure" : ""}`;
export const platformRoutes = new Elysia()
  .get(
    "/platform/activity",
    async ({ request, status }) =>
      (await operator(request, async (tx) => {
        const [usage] =
          await tx`select now() checked,count(*)::int sessions,count(distinct employee_id)::int employees from staff_sessions where expires>now() and refresh_expires>now()`;
        const events =
          await tx`select a.id,a.username,a.action,a.reason,a.created,w.slug from platform_audit a left join workspaces w on w.restaurant_id=a.restaurant_id order by a.id desc limit 50`;
        return { usage, events };
      })) ?? status(401, "Sign in again"),
  )
  .post(
    "/platform/session",
    async ({ headers, body, server, request, status, set }) => {
      if (
        await limited(
          "platform:" + (server?.requestIP(request)?.address ?? "local"),
          6,
        )
      )
        return status(429, "Try again later");
      const token = await authenticate(headers.origin, body);
      if (!token) return status(401, "Sign-in failed");
      set.headers["set-cookie"] = cookie(token);
      return { ok: true };
    },
    { body: signIn },
  )
  .delete(
    "/platform/session",
    async ({ request, status, set }) =>
      (await operator(request, async (tx, _, key) => {
        await tx`delete from platform_sessions where digest=${key}`;
        set.headers["set-cookie"] = cookie("");
        return { ok: true };
      })) ?? status(401, "Sign in again"),
  )
  .get(
    "/platform/restaurants",
    async ({ request, status, query }) =>
      (await operator(request, async (tx) => {
        const [counts] =
          await tx`select count(*)::int total,count(*) filter(where status='ACTIVE')::int active,count(*) filter(where status='SUSPENDED')::int suspended,count(*) filter(where status='PENDING')::int pending from restaurants_restaurant join workspaces on restaurant_id=id`;
        const rows =
          await tx`select r.id,w.slug,r.name,r.status,r.setup_complete setup,
 (select count(*)::int from restaurants_branch where restaurant_id=r.id) branches,
 (select count(*)::int from staff_logins where restaurant_id=r.id) staff
 from workspaces w join restaurants_restaurant r on r.id=w.restaurant_id
 where position(lower(${query.q ?? ""}) in lower(r.name||' '||w.slug))>0
 and (${query.status ?? ""}='' or r.status=${query.status ?? ""}) order by r.id desc limit 26 offset ${query.offset ?? 0}`;
        return { counts, rows: rows.slice(0, 25), more: rows.length > 25 };
      })) ?? status(401, "Sign in again"),
    {
      query: z.object({
        q: z.string().max(100).optional(),
        status: lifecycle.optional(),
        offset: z.coerce.number().int().min(0).max(1000000).optional(),
      }),
    },
  )
  .get(
    "/platform/restaurants/:id",
    async ({ request, params, status }) =>
      (await operator(request, async (tx) => {
        const [profile] =
          await tx`select r.name,r.address,r.email,r.phone,r.pan,r.legal_name,r.status,w.slug,r.setup_complete setup from restaurants_restaurant r join workspaces w on w.restaurant_id=r.id where r.id=${params.id}`;
        if (!profile) throw new Conflict("Restaurant unavailable");
        const branches =
          await tx`select id,name from restaurants_branch where restaurant_id=${params.id} order by id`;
        const staff =
          await tx`select l.employee_id id,l.username,p.role,b.name branch from staff_logins l join accounts_employeeprofile p on p.id=l.employee_id left join restaurants_branch b on b.id=p.branch_id where l.restaurant_id=${params.id} order by l.username`;
        const audit =
          await tx`select username,action,reason,created from platform_audit where restaurant_id=${params.id} order by id desc limit 50`;
        return { profile, branches, staff, audit };
      })) ?? status(401, "Sign in again"),
    { params: z.object({ id }) },
  )
  .post(
    "/platform/restaurants",
    async ({ request, body, status }) =>
      (await operator(request, async (tx, user) => {
        await checkRestaurantName(tx, body.name, undefined, body.slug);
        const [r] =
          await tx`insert into restaurants_restaurant(name,created_at,updated_at,status,setup_complete,menu_qr_token,primary_color,default_language,supported_languages,address,cover,email,legal_name,pan,payment_qr,phone,description,vat,logo)
 values(${body.name},now(),now(),'PENDING',false,gen_random_uuid(),'#17634e','en','en','','','','','','','','','','') returning id`;
        const created =
          await tx`insert into workspaces(restaurant_id,slug) values(${r.id},${body.slug}) on conflict do nothing returning restaurant_id`;
        if (!created.length) throw new Conflict("Identifier already in use");
        await createMember(tx, r.id, { ...body, role: "admin", branch: null });
        await tx`insert into platform_audit(username,restaurant_id,action,reason) values(${user},${r.id},'provision','')`;
        return { id: r.id };
      })) ?? status(401, "Sign in again"),
    { body: provision },
  )
  .post(
    "/platform/restaurants/:id",
    async ({ request, body, params, status }) =>
      (await operator(request, async (tx, user) => {
        const [r] =
          await tx`select id,status from restaurants_restaurant where id=${params.id} and exists(select from workspaces where restaurant_id=${params.id}) for update`;
        if (!r) throw new Conflict("Restaurant unavailable");
        if (body.action === "status") {
          if (r.status === body.status)
            throw new Conflict("Status already applied");
          await tx`update restaurants_restaurant set status=${body.status},updated_at=now() where id=${r.id}`;
        } else if (body.action === "correct") {
          await checkRestaurantName(tx, body.name, r.id);
          await tx`update restaurants_restaurant set name=${body.name},updated_at=now() where id=${r.id}`;
        } else if (body.action === "reset") {
          const [owner] =
            await tx`update accounts_employeeprofile set must_change_password=true,auth_version=auth_version+1,updated_at=now() where restaurant_id=${r.id} and id=${body.employee} and role='admin' returning user_id`;
          if (!owner) throw new Conflict("Administrator unavailable");
          await tx`update auth_user set password=${await encode(body.password)} where id=${owner.user_id}`;
          await tx`delete from staff_sessions where employee_id=${body.employee}`;
        } else {
          await tx`update accounts_employeeprofile set auth_version=auth_version+1 where restaurant_id=${r.id}`;
          await tx`delete from staff_sessions where employee_id in(select employee_id from staff_logins where restaurant_id=${r.id})`;
        }
        const action =
          body.action === "status"
            ? body.status
            : body.action === "reset"
              ? "reset:" + body.employee
              : body.action;
        await tx`insert into platform_audit(username,restaurant_id,action,reason) values(${user},${r.id},${action},${body.reason})`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { params: z.object({ id }), body: patch },
  )
  .post(
    "/setup",
    async ({ headers, body, status }) =>
      (await access(headers.authorization, "setup", async (tx, a) => {
        const [owner] =
          await tx`select id from accounts_employeeprofile where id=${a.employee} and branch_id is null`;
        if (!owner) throw new Denied();
        await checkRestaurantName(tx, body.name, a.restaurant);
        const updated =
          await tx`update restaurants_restaurant set name=${body.name},legal_name=${body.legalName},pan=${body.pan},vat=${body.vat},address=${body.address},phone=${body.phone},email=${body.email},setup_complete=true,updated_at=now() where id=${a.restaurant} and not setup_complete returning id`;
        if (!updated.length) throw new Conflict("Setup already completed");
        if (
          (
            await tx`select id from restaurants_branch where restaurant_id=${a.restaurant}`
          ).length
        )
          throw new Conflict("Review existing branches before setup");
        await tx`insert into restaurants_branch(restaurant_id,name,is_active,timezone,tax_percent,address,phone,payment_qr,created_at,updated_at)
 values(${a.restaurant},${body.branch},true,'Asia/Kathmandu',0,${body.address},${body.phone},'',now(),now())`;
        await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'setup.complete','restaurants.Restaurant',${a.restaurant},'{}',now())`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { body: setup },
  );
