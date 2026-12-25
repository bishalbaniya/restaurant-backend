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
  return await tx`select i.id::text id,o.id::text ticket,i.item_name dish,i.quantity,i.station,i.status,
 coalesce(nullif(t.label,''),'Table '||t.number,o.kind) destination,o.is_priority priority,
 concat_ws(' · ',nullif(o.notes,''),nullif(i.notes,'')) notes,
 array(select x->>'name' from jsonb_array_elements(i.option_snapshot) x) modifiers,
 floor(extract(epoch from now()-coalesce(i.sent_at,o.created_at))/60)::int minutes
 ${lines(tx, branch)} order by o.is_priority desc,o.created_at,i.id limit 200`;
}
export async function advance(
  tx: TransactionSql,
  branch: string,
  actor: string,
  restaurant: string,
  id: string,
  next: "preparing" | "ready",
) {
  const [line] =
    await tx`select o.id,i.status ${lines(tx, branch)} and i.id=${id} for update of o,i`;
  if (!line || line.status !== (next === "ready" ? "preparing" : "pending"))
    return false;
  await tx`update orders_orderitem set status=${next},updated_at=now(),ready_at=case when ${next}::text='ready' then now() else null end where id=${id}`;
  await tx`update orders_order set updated_at=now(),status=(select case
 when bool_and(status in ('ready','served')) then 'ready'
 when bool_or(status='ready') then 'partially_ready' else 'preparing' end
 from orders_orderitem where order_id=${line.id} and not is_deleted) where id=${line.id}`;
  await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp)
values(${restaurant},${actor},'order_item.status','orders.OrderItem',${id},${JSON.stringify({ status: next })},now())`;
  if (next === "ready")
    await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at)
 values(${branch},'waiter','ready',${"Order #" + line.id + " · Item ready"},${"ready:" + id},now(),now()) on conflict do nothing`;
  return true;
}
