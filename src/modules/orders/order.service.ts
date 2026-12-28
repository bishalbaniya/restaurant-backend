import { checkBooking } from "./seating";
import type { TransactionSql } from "postgres";
import type { Actor } from "../auth/auth.service";
import { digest } from "@/shared/security/password";
import { Conflict, type Draft } from "./order.model";
import { catalog } from "./order.repository";

export async function send(tx: TransactionSql, a: Actor, d: Draft) {
  const hash = digest(JSON.stringify([a.branch, d]));
  await tx`select pg_advisory_xact_lock(hashtextextended(${a.employee + ":" + d.requestId},0))`;
  const [existing] =
    await tx`select id,request_hash from orders_order where waiter_id=${a.employee} and request_id=${d.requestId}`;
  if (existing) {
    if (existing.request_hash !== hash)
      throw new Conflict("Request already used");
    return { id: existing.id };
  }
  let session = null;
  if (d.table) {
    const [table] =
      await tx`select t.id,t.status from restaurants_table t join restaurants_floor f on f.id=t.floor_id
 where t.id=${d.table} and f.branch_id=${a.branch} and not t.archived and not f.archived for update of t`;
    if (!table || !["free", "occupied"].includes(table.status))
      throw new Conflict("Table unavailable");
    const [live] =
      await tx`select id,checkout_requested_at from restaurants_tablesession where table_id=${table.id} and is_active for update`;
    if ((live?.id ?? null) !== d.session || live?.checkout_requested_at)
      throw new Conflict("Table changed. Reload before sending.");
    if (!live && table.status !== "free")
      throw new Conflict("Table unavailable");
    if (!live) await checkBooking(tx, table.id);
    session =
      live?.id ??
      (
        await tx`insert into restaurants_tablesession(table_id,is_active,cover_count,opened_at,created_at,updated_at) values(${table.id},true,1,now(),now(),now()) returning id`
      )[0].id;
    await tx`update restaurants_table set status='occupied' where id=${table.id}`;
  }
  const [order] =
    await tx`insert into orders_order(customer_name,waiter_id,request_id,request_hash,kind,dispatch_branch_id,session_id,status,notes,is_priority,is_deleted,created_at,updated_at)
 values(${d.table ? null : (d.customer ?? null)},${a.employee},${d.requestId},${hash},${d.kind},${session ? null : a.branch},${session},'confirmed',${d.notes},${d.priority},false,now(),now()) returning id`;
  for (const line of d.items) {
    const [item] =
      await tx`select i.id,i.name,coalesce(bi.price,i.price)::text price,coalesce(nullif(bi.station,''),i.station) station
 ${catalog(tx, a)} and i.id=${line.dish} for share of i,c,m`;
    if (!item || item.price !== line.price)
      throw new Conflict("Dish unavailable or price changed");
    const options =
      await tx`select g.id,g.min_select,g.max_select,g.is_required,o.id option,o.name,o.price_delta::text price
 from menus_modifiergroup g left join menus_modifieroption o on o.group_id=g.id where not g.archived and g.item_id=${item.id} order by g.id,o.id`;
    const selected = options.filter((o) => line.options.includes(o.option));
    if (selected.length !== line.options.length)
      throw new Conflict("Invalid options");
    for (const group of options) {
      const n = selected.filter((o) => o.id === group.id).length;
      if (
        n < group.min_select ||
        n > group.max_select ||
        (!n && group.is_required)
      )
        throw new Conflict("Check modifier limits");
    }
    const snapshot = JSON.stringify(
      selected.map((o) => ({ id: o.option, name: o.name, price: o.price })),
    );
    const [added] =
      await tx`insert into orders_orderitem(order_id,menu_item_id,quantity,unit_price,item_name,station,status,notes,option_snapshot,is_deleted,sent_at,created_at,updated_at)
 select ${order.id},${item.id},${line.quantity},${item.price},${item.name},${item.station},'pending',${line.notes},${snapshot}::jsonb,false,now(),now(),now()
 where ${item.price}::numeric+coalesce((select sum((v->>'price')::numeric) from jsonb_array_elements(${snapshot}::jsonb) v),0)>=0 returning id`;
    if (!added) throw new Conflict("Invalid price");
    for (const o of selected)
      await tx`insert into orders_orderitem_modifiers(orderitem_id,modifieroption_id) values(${added.id},${o.option})`;
  }
  const stock =
    await tx`select g.id,sum(r.quantity*i.quantity)::text quantity from orders_orderitem i join restaurants_recipe r on r.item_id=i.menu_item_id join restaurants_ingredient g on g.id=r.ingredient_id where i.order_id=${order.id} and g.branch_id=${a.branch} group by g.id order by g.id`;
  for (const row of stock) {
    const changed =
      await tx`update restaurants_ingredient set stock=stock-${row.quantity}::numeric where id=${row.id} and branch_id=${a.branch} and stock>=${row.quantity}::numeric returning id`;
    if (!changed.length) throw new Conflict("Insufficient stock");
    await tx`insert into restaurants_movement(ingredient_id,quantity,reason,actor_id,order_id,created_at,updated_at) values(${row.id},-${row.quantity}::numeric,'sale',${a.employee},${order.id},now(),now())`;
  }
  if (d.priority)
    await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at) values(${a.branch},'manager','priority',${"Priority order #" + order.id},${"priority:" + order.id},now(),now())`;
  await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at) values(${a.branch},'kitchen','submitted',${"New order #" + order.id},${"submitted:" + order.id},now(),now())`;
  return { id: order.id };
}
export async function serve(
  tx: TransactionSql,
  a: Actor,
  input: string | string[],
) {
  const ids = typeof input === "string" ? [input] : [...new Set(input)];
  const lines =
    await tx`select o.id, coalesce('visit:'||o.session_id, 'pickup:'||o.id) party
 from orders_orderitem i join orders_order o on o.id=i.order_id
 left join restaurants_tablesession s on s.id=o.session_id left join restaurants_table t on t.id=s.table_id left join restaurants_floor f on f.id=t.floor_id
 where i.id in ${tx(ids)} and coalesce(o.dispatch_branch_id,f.branch_id)=${a.branch}
 and (o.session_id is null or s.is_active) and i.status='ready' and not i.is_deleted and not o.is_deleted
 and o.status in ('preparing','partially_ready','ready') order by o.id,i.id for update of o,i`;
  if (
    lines.length !== ids.length ||
    lines.some((line) => line.party !== lines[0].party)
  )
    throw new Conflict("Order changed. Refresh and try again.");
  const orders = [...new Set(lines.map((line) => line.id))];
  await tx`update orders_orderitem set status='served',served_at=now(),updated_at=now() where id in ${tx(ids)}`;
  await tx`update orders_order set updated_at=now(),status=(select case
 when bool_and(status='served') then 'served'
 when bool_and(status in ('ready','served')) then 'ready'
 when bool_or(status='ready') then 'partially_ready' else 'preparing' end
 from orders_orderitem where order_id=orders_order.id and not is_deleted) where id in ${tx(orders)}`;
  return { ok: true };
}
