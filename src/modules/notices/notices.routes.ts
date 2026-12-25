import { Elysia } from "elysia";
import { z } from "zod";
import { access, Denied } from "../auth/auth.service";
import { id } from "../orders/order.model";
export const notices = new Elysia()
  .get(
    "/notices",
    async ({ headers, status }) =>
      (await access(
        headers.authorization,
        "notices",
        async (tx, a) =>
          await tx`
 select n.id,n.event,n.message,n.created_at created from accounts_notice n
 join restaurants_branch b on b.id=n.branch_id
 where b.restaurant_id=${a.restaurant} and n.branch_id=${a.branch} and n.role=${a.role}
 and n.created_at>now()-interval '2 hours'
 and not exists(select from accounts_notice_acknowledged ack where ack.notice_id=n.id and ack.employeeprofile_id=${a.employee})
 and case n.event
 when 'ready' then exists(select from orders_orderitem i join orders_order o on o.id=i.order_id where i.id=substring(n.key from '^ready:([0-9]{1,18})$')::bigint and i.status='ready' and not i.is_deleted and o.waiter_id=${a.employee})
 when 'submitted' then exists(select from orders_orderitem i where i.order_id=substring(n.key from '^submitted:([0-9]{1,18})$')::bigint and i.status='pending' and not i.is_deleted)
 when 'checkout' then exists(select from orders_bill where id=substring(n.key from '^checkout:([0-9]{1,18})$')::bigint and not is_paid)
 when 'payment' then n.created_at>now()-interval '5 minutes'
 when 'priority' then n.created_at>now()-interval '10 minutes'
 else false end
 order by n.id desc limit 20`,
      )) ?? status(401, "Sign in again"),
  )
  .post(
    "/notices/:id/dismiss",
    async ({ params, headers, status }) =>
      (await access(headers.authorization, "notices", async (tx, a) => {
        const [notice] =
          await tx`select n.id from accounts_notice n join restaurants_branch b on b.id=n.branch_id where n.id=${params.id} and n.branch_id=${a.branch} and b.restaurant_id=${a.restaurant} and n.role=${a.role}`;
        if (!notice) throw new Denied();
        await tx`insert into accounts_notice_acknowledged(notice_id,employeeprofile_id) values(${notice.id},${a.employee}) on conflict do nothing`;
        return { ok: true };
      })) ?? status(401, "Sign in again"),
    { params: z.object({ id }) },
  );
