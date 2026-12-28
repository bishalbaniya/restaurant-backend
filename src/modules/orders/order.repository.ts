import type { TransactionSql } from "postgres";
import type { Actor } from "../auth/auth.service";
export async function tables(tx: TransactionSql, a: Actor) {
  return await tx`select t.id::text id,coalesce(nullif(t.label,''),'Table '||t.number) label,t.capacity,t.status,
 f.id::text "floorId",f.name "floorName",t.shape,t.plan_x x,t.plan_y y,t.plan_w w,t.plan_h h,concat_ws(' · ',f.name,room.name) floor,
 (select min(o.id)::text from orders_order o where o.session_id=s.id and not o.is_deleted and o.status not in ('paid','cancelled') having bool_and(o.status='served')) billable,
 exists(select from orders_order o where o.session_id=s.id and not o.is_deleted and o.status<>'cancelled') ordered,
 coalesce((select json_agg(json_build_object('id',r.id::text,'customer',r.customer,'guests',r.guests,'starts',r.starts,'ends',r.ends,'active',r.starts<=now()) order by r.starts) from restaurants_reservation r where r.table_id=t.id and not r.cancelled and r.ends>now()),'[]') bookings,
 s.cover_count covers,
 (select checkout_bill_id::text from orders_order where session_id=s.id and status='bill_requested' and not exists(select from payments_paymentrecord p where p.bill_id=checkout_bill_id) limit 1) bill,
 s.id::text session,s.checkout_requested_at is not null checkout
 from restaurants_floor f join restaurants_table t on t.floor_id=f.id
 left join dining_rooms room on room.id=t.room_id
 left join restaurants_tablesession s on s.table_id=t.id and s.is_active
 where f.branch_id=${a.branch} and not f.archived and not t.archived
 order by f.position,f.id,t.number`;
}
export function catalog(tx: TransactionSql, a: Actor) {
  return tx`from menus_menuitem i join menus_menucategory c on c.id=i.category_id join menus_menu m on m.id=c.menu_id
 join restaurants_branch b on b.restaurant_id=m.restaurant_id and b.id=${a.branch}
 left join menus_branchitem bi on bi.item_id=i.id and bi.branch_id=b.id
 where m.restaurant_id=${a.restaurant} and m.is_active and not m.is_draft and c.is_active and not i.is_deleted
 and i.is_available and coalesce(bi.available,true) and coalesce(bi.price,i.price)>=0
 and (not exists(select from menus_availabilityschedule where item_id=i.id)
 or exists(select from menus_availabilityschedule where item_id=i.id and weekday=extract(isodow from now() at time zone b.timezone)-1
 and (now() at time zone b.timezone)::time >= available_from and (now() at time zone b.timezone)::time < available_until))`;
}
export async function menu(
  tx: TransactionSql,
  a: Actor,
  search: string,
  offset: number,
) {
  return await tx`select i.id::text id,i.name,c.name category,coalesce(bi.price,i.price)::text price,
 coalesce((select jsonb_agg(jsonb_build_object('name',g.name,'min',greatest(g.min_select,g.is_required::int),'max',g.max_select,'options',
 (select coalesce(jsonb_agg(jsonb_build_object('id',o.id::text,'name',o.name,'price',o.price_delta::text) order by o.id),'[]'::jsonb)
 from menus_modifieroption o where o.group_id=g.id)) order by g.id) from menus_modifiergroup g where not g.archived and g.item_id=i.id),'[]'::jsonb)::text groups
 ${catalog(tx, a)} and position(lower(${search}) in lower(i.name||' '||c.name))>0
 order by i.is_featured desc,c.sort_order,i.sort_order,i.id limit 40 offset ${offset}`.then(
    (rows) => rows.map((row) => ({ ...row, groups: JSON.parse(row.groups) })),
  );
}
export async function rounds(tx: TransactionSql, a: Actor, table?: string) {
  return await tx`select o.id::text id,o.created_at placed,t.id::text "tableId",case when o.status='bill_requested' and not exists(select from payments_paymentrecord p where p.bill_id=o.checkout_bill_id) then o.checkout_bill_id::text end bill,o.kind,o.status,o.is_priority priority,o.notes,s.id::text session,
 coalesce(nullif(t.label,''),'Table '||t.number,concat_ws(' · ',initcap(o.kind),o.customer_name)) destination,
 jsonb_agg(jsonb_build_object('id',i.id::text,'name',i.item_name,'quantity',i.quantity,'status',i.status,'notes',i.notes) order by i.id)::text items
 from orders_order o join orders_orderitem i on i.order_id=o.id and not i.is_deleted
 left join restaurants_tablesession s on s.id=o.session_id left join restaurants_table t on t.id=s.table_id left join restaurants_floor f on f.id=t.floor_id
 where coalesce(o.dispatch_branch_id,f.branch_id)=${a.branch} and not o.is_deleted and o.status not in ('cancelled','open')
 and ${table ? tx`t.id=${table} and (o.status<>'paid' or o.id in (select h.id from orders_order h join restaurants_tablesession hs on hs.id=h.session_id where hs.table_id=${table} and h.status='paid' and not h.is_deleted order by h.created_at desc,h.id desc limit 30))` : tx`o.status<>'paid'`}
 group by o.id,t.id,s.id order by o.is_priority desc,o.created_at,o.id`.then(
    (rows) => rows.map((row) => ({ ...row, items: JSON.parse(row.items) })),
  );
}
