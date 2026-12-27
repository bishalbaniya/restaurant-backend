import { checkRestaurantName } from "../auth/restaurant-name";
import { Elysia } from "elysia";
import { z } from "zod";
import { access, bearer, Denied } from "../auth/auth.service";
import { Conflict, id } from "../orders/order.model";
import { owner } from "../team/team.service";
import { settings } from "./settings.model";
export const settingsRoutes = new Elysia()
  .get(
    "/settings",
    async ({ headers, status }) =>
      (await access(headers.authorization, "staff", async (tx, a) => {
        await owner(tx, a);
        const [row] =
          await tx`select r.name,r.legal_name "legalName",r.pan,r.vat,r.phone,r.address,r.email,r.updated_at::text revision,b.id "branchId",b.updated_at::text "branchRevision",b.tax_percent::text tax from restaurants_restaurant r join restaurants_branch b on b.restaurant_id=r.id where r.id=${a.restaurant} and b.id=${a.branch} and b.is_active`;
        if (!row) throw new Denied();
        const hours =
          await tx`select weekday as day,to_char(opens_at,'HH24:MI') as open,to_char(closes_at,'HH24:MI') as close,is_closed as closed from restaurants_openinghours where branch_id=${a.branch} order by weekday`;
        return { ...row, hours };
      })) ?? status(401, "Sign in again"),
  )
  .post(
    "/settings",
    async ({ headers, status, body: b }) =>
      (await access(headers.authorization, "manage", async (tx, a) => {
        await owner(tx, a);
        if (b.branchId !== a.branch) throw new Denied();
        await checkRestaurantName(tx, b.name, a.restaurant);
        const changed =
          await tx`update restaurants_restaurant set name=${b.name},legal_name=${b.legalName},pan=${b.pan},vat=${b.vat},phone=${b.phone},email=${b.email},address=${b.address},updated_at=clock_timestamp() where id=${a.restaurant} and updated_at::text=${b.revision} returning id`;
        const site =
          await tx`update restaurants_branch set tax_percent=${b.tax},updated_at=clock_timestamp() where id=${a.branch} and restaurant_id=${a.restaurant} and updated_at::text=${b.branchRevision} returning id`;
        if (!changed.length || !site.length)
          throw new Conflict("Settings changed. Reload before saving.");
        for (const h of b.hours)
          await tx`insert into restaurants_openinghours(branch_id,weekday,opens_at,closes_at,is_closed) values(${a.branch},${h.day},${h.open},${h.close},${h.closed}) on conflict(branch_id,weekday) do update set opens_at=excluded.opens_at,closes_at=excluded.closes_at,is_closed=excluded.is_closed`;
        await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'settings.update','restaurants.Branch',${a.branch},jsonb_build_object('tax',${b.tax}::text),now())`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { body: settings },
  )
  .post(
    "/account/branch",
    async ({ headers, status, body }) =>
      (await access(headers.authorization, "manage", async (tx, a) => {
        await owner(tx, a);
        const [site] =
          await tx`select id from restaurants_branch where restaurant_id=${a.restaurant} and id=${body.branch} and is_active for share`;
        if (!site) throw new Denied();
        await tx`update staff_sessions set tenant_id=${a.restaurant},selected_branch=${site.id},expires=now() where digest=${bearer(headers.authorization)} and employee_id=${a.employee}`;
        await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'branch.switch','restaurants.Branch',${site.id},'{}',now())`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { body: z.strictObject({ branch: id }) },
  );
