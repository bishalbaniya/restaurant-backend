import type { TransactionSql } from "postgres";
function lines(tx: TransactionSql, branch: string) {
  return tx`from orders_orderitem i join orders_order o on o.id=i.order_id
 left join restaurants_tablesession s on s.id=o.session_id
 left join restaurants_table t on t.id=s.table_id
 left join restaurants_floor f on f.id=t.floor_id
 where coalesce(o.dispatch_branch_id,f.branch_id)=${branch}
 and (o.session_id is null or s.is_active) and not o.is_deleted and not i.is_deleted
 and o.status in ('confirmed','preparing','partially_ready') and i.status in ('pending','preparing')`;
}
export async function tickets(tx: TransactionSql, branch: string) {
  return await tx`select i.id::text id,o.session_id::text session,o.id::text ticket,i.item_name dish,i.quantity,i.station,i.status,
 coalesce(nullif(t.label,''),'Table '||t.number,concat_ws(' · ',initcap(o.kind),o.customer_name)) destination,o.is_priority priority,
 o.notes as "orderNote",i.notes notes,
 array(select x->>'name' from jsonb_array_elements(i.option_snapshot) x) modifiers,
 floor(extract(epoch from now()-coalesce(i.sent_at,o.created_at))/60)::int minutes
 ${lines(tx, branch)} order by o.is_priority desc,o.created_at,o.id,i.id`;
}
export async function advance(
  tx: TransactionSql,
  branch: string,
  actor: string,
  restaurant: string,
  input: string | string[],
  next: "preparing" | "ready",
) {
  const ids = typeof input === "string" ? [input] : [...new Set(input)];
  const selected =
    await tx`select o.id,i.status ${lines(tx, branch)} and i.id in ${tx(ids)} order by o.id,i.id for update of o,i`;
  if (
    selected.length !== ids.length ||
    selected.some(
      (line) => line.status !== (next === "ready" ? "preparing" : "pending"),
    )
  )
    return false;
  const orders = [...new Set(selected.map((line) => line.id))];
  await tx`update orders_orderitem set status=${next},updated_at=now(),ready_at=case when ${next}::text='ready' then now() else null end where id in ${tx(ids)}`;
  await tx`update orders_order set updated_at=now(),status=(select case
 when bool_and(status in ('ready','served')) then 'ready'
 when bool_or(status='ready') then 'partially_ready' else 'preparing' end
 from orders_orderitem where order_id=orders_order.id and not is_deleted) where id in ${tx(orders)}`;
  await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp)
select ${restaurant},${actor},'order_item.status','orders.OrderItem',id,${JSON.stringify({ status: next })},now() from orders_orderitem where id in ${tx(ids)}`;
  if (next === "ready")
    await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at)
 select ${branch},'waiter','ready','Item ready','ready:'||id,now(),now() from orders_orderitem where id in ${tx(ids)} on conflict do nothing`;
  return true;
}
