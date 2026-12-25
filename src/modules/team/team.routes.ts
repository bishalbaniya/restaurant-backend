import { Elysia } from "elysia";
import { z } from "zod";
import { access } from "../auth/auth.service";
import { command } from "./team.model";
import { manage, owner } from "./team.service";
export const teamRoutes = new Elysia()
  .get(
    "/team",
    async ({ headers, status, query }) =>
      (await access(headers.authorization, "staff", async (tx, a) => {
        await owner(tx, a);
        const branches =
          await tx`select id,name,address,phone,updated_at::text revision from restaurants_branch where restaurant_id=${a.restaurant} and is_active order by name,id`;
        const staff =
          await tx`select p.id,l.username,p.role,p.branch_id branch,u.is_active active,p.auth_version version,p.must_change_password temporary from staff_logins l join accounts_employeeprofile p on p.id=l.employee_id join auth_user u on u.id=p.user_id where l.restaurant_id=${a.restaurant} and not u.is_superuser and position(lower(${query.q ?? ""}) in lower(l.username))>0 order by lower(l.username),p.id limit 26 offset ${query.offset ?? 0}`;
        return { branches, staff: staff.slice(0, 25), more: staff.length > 25 };
      })) ?? status(401, "Sign in again"),
    {
      query: z.strictObject({
        q: z.string().max(80).optional(),
        offset: z.coerce.number().int().min(0).max(1000000).optional(),
      }),
    },
  )
  .post(
    "/team",
    async ({ headers, status, body }) =>
      (await access(headers.authorization, "manage", async (tx, a) =>
        manage(tx, a, body),
      )) ?? status(401, "Sign in again"),
    { body: command },
  );
