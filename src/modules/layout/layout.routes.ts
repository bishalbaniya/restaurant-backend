import { Elysia } from "elysia";
import { access, Denied } from "../auth/auth.service";
import { mutation } from "../auth/mutation";
import { layoutCommand } from "./layout.model";
import { Conflict } from "../orders/order.model";
export const layoutRoutes = new Elysia()
  .get(
    "/layout",
    async ({ headers, status }) =>
      (await access(headers.authorization, "configure", async (tx, a) => {
        const floors =
          await tx`select id,name,position,xmin::text revision from restaurants_floor where branch_id=${a.branch} and not archived order by position,id`;
        const tables =
          await tx`select t.id,t.floor_id floor,t.number,t.label,t.capacity,t.shape,coalesce(t.plan_x,0) x,coalesce(t.plan_y,0) y,t.plan_w w,t.plan_h h,t.status,t.assigned_to_id waiter,t.xmin::text revision from restaurants_table t join restaurants_floor f on f.id=t.floor_id where f.branch_id=${a.branch} and not f.archived and not t.archived order by t.number`;
        const waiters =
          await tx`select p.id,l.username name from accounts_employeeprofile p join staff_logins l on p.id=l.employee_id join auth_user u on u.id=p.user_id where p.restaurant_id=${a.restaurant} and p.branch_id=${a.branch} and p.role='waiter' and u.is_active order by l.username`;
        return { floors, tables, waiters };
      })) ?? status(401, "Sign in again"),
  )
  .post(
    "/layout",
    async ({ headers, body: b, status }) =>
      (await mutation(
        headers.authorization,
        "configure",
        "layout",
        async (tx, a) => {
          await tx`select id from restaurants_branch where id=${a.branch} and restaurant_id=${a.restaurant} for update`;
          let target: string;
          const isFloor = b.action === "floor" || b.action === "archiveFloor";
          if (isFloor) {
            if (b.id) {
              const [row] =
                await tx`select xmin::text revision from restaurants_floor where branch_id=${a.branch} and id=${b.id} and not archived for update`;
              if (!row) throw new Denied();
              if (row.revision !== b.revision)
                throw new Conflict("Floor changed. Reload.");
            }
            if (b.action === "archiveFloor") {
              if (
                (
                  await tx`select id from restaurants_table where floor_id=${b.id} and not archived limit 1`
                ).length
              )
                throw new Conflict("Move or archive its tables first.");
              await tx`update restaurants_floor set archived=true where id=${b.id}`;
              target = b.id;
            } else {
              const [row] = b.id
                ? await tx`update restaurants_floor set name=${b.name},position=${b.position} where id=${b.id} returning id`
                : await tx`insert into restaurants_floor(branch_id,name,position,archived,layout_image) values(${a.branch},${b.name},${b.position},false,'') returning id`;
              target = row.id;
            }
          } else {
            if (b.id) {
              const [t] =
                await tx`select t.xmin::text revision,t.status,t.floor_id from restaurants_table t join restaurants_floor f on f.id=t.floor_id where t.id=${b.id} and f.branch_id=${a.branch} and not t.archived for update of t`;
              if (!t) throw new Denied();
              if (t.revision !== b.revision)
                throw new Conflict("Table changed. Reload.");
              const [usage] =
                await tx`select exists(select from restaurants_tablesession where table_id=${b.id} and is_active) busy,exists(select from restaurants_reservation where table_id=${b.id} and not cancelled and ends>now()) booked`;
              if (
                (usage.busy || usage.booked) &&
                (b.action === "archiveTable" || b.floor !== t.floor_id)
              )
                throw new Conflict("Active service or reservation.");
              if (
                b.action === "table" &&
                usage.busy !== (b.status === "occupied")
              )
                throw new Conflict("Occupancy follows live service.");
            }
            if (b.action === "archiveTable") {
              await tx`update restaurants_table set archived=true where id=${b.id}`;
              target = b.id;
            } else {
              if (
                (!b.id && b.status === "occupied") ||
                b.x + b.w > 100.001 ||
                b.y + b.h > 100.001
              )
                throw new Conflict("Check status and table boundaries.");
              if (
                !(
                  await tx`select id from restaurants_floor where id=${b.floor} and branch_id=${a.branch} and not archived`
                ).length
              )
                throw new Denied();
              if (
                b.waiter &&
                !(
                  await tx`select p.id from accounts_employeeprofile p join auth_user u on u.id=p.user_id where p.id=${b.waiter} and p.role='waiter' and p.branch_id=${a.branch} and p.restaurant_id=${a.restaurant} and u.is_active for share`
                ).length
              )
                throw new Denied();
              if (
                (
                  await tx`select id from restaurants_table where floor_id=${b.floor} and number=${b.number} and id<>${b.id ?? "0"} and not archived`
                ).length
              )
                throw new Conflict("Table number already used.");
              const values = {
                floor_id: b.floor,
                number: b.number,
                label: b.label,
                capacity: b.capacity,
                shape: b.shape,
                plan_x: b.x,
                plan_y: b.y,
                plan_w: b.w,
                plan_h: b.h,
                status: b.status,
                assigned_to_id: b.waiter,
              };
              const [row] = b.id
                ? await tx`update restaurants_table set ${tx(values)} where id=${b.id} returning id`
                : await tx`insert into restaurants_table ${tx({ ...values, qr_token: crypto.randomUUID(), qr_code: "", archived: false })} returning id`;
              target = row.id;
            }
          }
          await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},${"layout." + b.action},${isFloor ? "restaurants.Floor" : "restaurants.Table"},${target},'{}',now())`;
          return { id: target };
        },
      )) ?? status(401, "Sign in again"),
    { body: layoutCommand },
  );
