import type { TransactionSql } from "postgres";
import type { Actor } from "../auth/auth.service";
import { Conflict } from "../orders/order.model";
import { digest } from "@/shared/security/password";
import type { Payment } from "./billing.model";
export async function checkout(
  tx: TransactionSql,
  a: Actor,
  order: string,
  discount: string,
) {
  const [scope] = await tx`select o.session_id,s.table_id from orders_order o
 left join restaurants_tablesession s on s.id=o.session_id left join restaurants_table t on t.id=s.table_id left join restaurants_floor f on f.id=t.floor_id
 where o.id=${order} and coalesce(o.dispatch_branch_id,f.branch_id)=${a.branch} and not o.is_deleted`;
  if (!scope) throw new Conflict("Order unavailable");
  if (scope.session_id) {
    await tx`select id from restaurants_table where id=${scope.table_id} for update`;
    const [session] =
      await tx`select id from restaurants_tablesession where id=${scope.session_id} and is_active and table_id=${scope.table_id} for update`;
    if (!session) throw new Conflict("Session closed");
  }
  const rounds = await tx`select id,status,checkout_bill_id from orders_order
 where ${scope.session_id ? tx`session_id=${scope.session_id}` : tx`id=${order} and dispatch_branch_id=${a.branch}`}
 and not is_deleted and status not in ('cancelled','paid') order by id for update`;
  if (!rounds.some((r) => r.id === order))
    throw new Conflict("Order unavailable");
  if (rounds[0].checkout_bill_id) {
    const [existing] =
      await tx`select bill_id id from invoices join orders_bill on orders_bill.id=bill_id where bill_id=${rounds[0].checkout_bill_id} and discount=${discount} and branch_id=${a.branch} and restaurant_id=${a.restaurant}`;
    if (!existing) throw new Conflict("Bill already issued");
    return { id: existing.id };
  }
  if (rounds.some((r) => r.status !== "served" || r.checkout_bill_id))
    throw new Conflict("Finish service before checkout");
  const ids = rounds.map((r) => r.id);
  const [bill] = await tx`with lines as (
 select i.id,i.item_name,i.quantity,i.status,i.option_snapshot,
 (i.unit_price+coalesce((select sum((m->>'price')::numeric) from jsonb_array_elements(i.option_snapshot) m),0))*i.quantity cost
 from orders_orderitem i where i.order_id in ${tx(ids)} and not i.is_deleted
 ), summary as (
 select sum(cost) subtotal,jsonb_agg(jsonb_build_object('name',item_name,'quantity',quantity,'options',option_snapshot,'total',cost::numeric(10,2)::text) order by id) items
 from lines having bool_and(status='served' and option_snapshot is not null)
 ), totals as (
 select subtotal,items,${discount}::numeric discount,round((subtotal-${discount}::numeric)*b.tax_percent/100,2) tax,
 jsonb_build_object('restaurant',r.name,'business',r.legal_name,'logo',r.logo,'branch',b.name,'address',coalesce(nullif(b.address,''),r.address),'phone',coalesce(nullif(b.phone,''),r.phone),
 'pan',r.pan,'vat',r.vat,'taxRate',b.tax_percent::text,'lines',items) snapshot
 from summary join restaurants_branch b on b.id=${a.branch} join restaurants_restaurant r on r.id=b.restaurant_id where subtotal>${discount}::numeric
 )
 insert into orders_bill(order_id,subtotal,tax,discount,total,payment_method,split_count,is_paid,receipt_printed,currency,receipt,created_at,updated_at)
 select ${ids.at(-1)},subtotal,tax,discount,subtotal-discount+tax,'cash',1,false,false,'NPR',snapshot,now(),now() from totals returning id`;
  if (!bill) throw new Conflict("Review order lines and discount");
  await tx`insert into invoices(restaurant_id,branch_id,bill_id,number) values(${a.restaurant},${a.branch},${bill.id},${"INV-" + bill.id})`;
  await tx`update orders_order set checkout_bill_id=${bill.id},status='bill_requested',updated_at=now() where id in ${tx(ids)}`;
  if (scope.session_id)
    await tx`update restaurants_tablesession set checkout_requested_at=now() where id=${scope.session_id}`;
  await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at) values(${a.branch},'cashier','checkout',${"Checkout #" + bill.id},${"checkout:" + bill.id},now(),now())`;
  return { id: bill.id };
}
export async function reopen(tx: TransactionSql, a: Actor, bill: string) {
  const [row] =
    await tx`select b.id,o.session_id from orders_bill b join invoices v on v.bill_id=b.id join orders_order o on o.id=b.order_id where b.id=${bill} and v.restaurant_id=${a.restaurant} and v.branch_id=${a.branch} and not b.is_paid and b.voided_at is null for update of b`;
  if (
    !row ||
    (
      await tx`select 1 from payments_paymentrecord where bill_id=${bill} limit 1`
    ).length
  )
    throw new Conflict("Checkout changed or payment already started");
  const orders =
    await tx`update orders_order set checkout_bill_id=null,status='served',updated_at=now() where checkout_bill_id=${bill} and status='bill_requested' returning id`;
  if (!orders.length) throw new Conflict("Checkout changed");
  if (row.session_id)
    await tx`update restaurants_tablesession set checkout_requested_at=null,updated_at=now() where id=${row.session_id} and is_active`;
  await tx`update orders_bill set voided_at=now(),updated_at=now() where id=${bill}`;
  await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'checkout.undo','orders.Bill',${bill},'{}',now())`;
  return { ok: true };
}
export async function bills(
  tx: TransactionSql,
  a: Actor,
  paid: boolean,
  offset: number,
) {
  return await tx`select b.id,v.number,coalesce(nullif(t.label,''),'Table '||t.number,concat_ws(' · ',initcap(o.kind),o.customer_name)) destination,b.subtotal::text,b.tax::text,b.discount::text,b.total::text,b.paid_at,
 (b.total-coalesce((select sum(amount) from payments_paymentrecord where bill_id=b.id),0))::text balance,
 b.receipt::text receipt from invoices v join orders_bill b on b.id=v.bill_id
 join orders_order o on o.id=b.order_id left join restaurants_tablesession s on s.id=o.session_id left join restaurants_table t on t.id=s.table_id
 where v.restaurant_id=${a.restaurant} and v.branch_id=${a.branch} and b.voided_at is null and b.is_paid=${paid}
 order by v.issued desc,b.id desc limit 40 offset ${offset}`.then((rows) =>
    rows.map((row) => ({ ...row, receipt: JSON.parse(row.receipt) })),
  );
}
export async function lookup(tx: TransactionSql, a: Actor, request: string) {
  const [result] =
    await tx`select p.bill_id id,p.amount::text,p.method,p.reference,b.is_paid paid,r.fingerprint
 from payment_requests r join payments_paymentrecord p on p.request_id=r.request and p.restaurant_id=r.restaurant_id join orders_bill b on b.id=p.bill_id
 where r.request=${request} and r.employee_id=${a.employee} and r.branch_id=${a.branch} and r.restaurant_id=${a.restaurant}`;
  return result;
}
export async function pay(tx: TransactionSql, a: Actor, p: Payment) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${a.restaurant + ":" + p.requestId},0))`;
  const fingerprint = digest(JSON.stringify(p));
  const previous = await lookup(tx, a, p.requestId);
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw new Conflict("Request already used");
    return { id: previous.id, paid: previous.paid };
  }
  const [bill] =
    await tx`select b.id,b.is_paid,b.voided_at,o.session_id from orders_bill b join invoices v on v.bill_id=b.id join orders_order o on o.id=b.order_id
 where b.id=${p.bill} and v.restaurant_id=${a.restaurant} and v.branch_id=${a.branch} for update of b`;
  if (!bill || bill.is_paid || bill.voided_at)
    throw new Conflict("Bill unavailable");
  const [balance] =
    await tx`select total-coalesce((select sum(amount) from payments_paymentrecord where bill_id=b.id),0) remaining from orders_bill b where id=${p.bill}`;
  if (balance.remaining !== p.expectedBalance)
    throw new Conflict("Balance changed. Reload before collecting.");
  const [payment] =
    await tx`insert into payments_paymentrecord(bill_id,restaurant_id,cashier_id,shift_id,method,amount,reference,request_id,created_at,updated_at)
 select ${p.bill},${a.restaurant},${a.employee},(select id from accounts_shift where employee_id=${a.employee} and branch_id=${a.branch} and closed_at is null for share),
 ${p.method},${p.amount},${p.reference},${p.requestId},now(),now() where ${p.amount}::numeric<=${p.expectedBalance}::numeric on conflict do nothing returning id`;
  if (!payment)
    throw new Conflict("Check amount, request ID and payment reference");
  await tx`insert into payment_requests(restaurant_id,branch_id,bill_id,employee_id,request,fingerprint) values(${a.restaurant},${a.branch},${p.bill},${a.employee},${p.requestId},${fingerprint})`;
  const paid = p.amount === p.expectedBalance;
  if (paid) {
    await tx`update orders_bill set is_paid=true,paid_at=now(),updated_at=now(),split_count=t.n,payment_method=case when t.n>1 then 'split' else ${p.method} end,receipt=receipt||jsonb_build_object('payments',t.payments)
 from (select count(*) n,jsonb_agg(jsonb_build_object('amount',amount::text,'method',method,'reference',reference) order by id) payments from payments_paymentrecord where bill_id=${p.bill}) t where id=${p.bill}`;
    await tx`update orders_order set status='paid',closed_at=now(),updated_at=now() where checkout_bill_id=${p.bill}`;
    if (bill.session_id) {
      const [session] =
        await tx`update restaurants_tablesession set is_active=false,closed_at=now(),updated_at=now() where id=${bill.session_id} and is_active returning table_id`;
      if (!session) throw new Conflict("Session inconsistent");
      await tx`update restaurants_table set status='free',assigned_to_id=null where id=${session.table_id}`;
    }
  }
  await tx`insert into analytics_auditlog(restaurant_id,actor_id,action,target_type,target_id,delta,timestamp) values(${a.restaurant},${a.actor},'payment.record','payments.PaymentRecord',${payment.id},jsonb_build_object('bill',${p.bill}::text,'amount',${p.amount}::text),now())`;
  await tx`insert into accounts_notice(branch_id,role,event,message,key,created_at,updated_at) values(${a.branch},'cashier','payment',${"Bill #" + p.bill + (paid ? " paid" : " · partial payment recorded")},${"payment:" + payment.id},now(),now())`;
  return { id: p.bill, paid };
}
