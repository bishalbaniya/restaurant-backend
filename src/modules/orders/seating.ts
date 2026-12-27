import type { TransactionSql } from "postgres";
import { z } from "zod";
import type { Actor } from "../auth/auth.service";
import { Conflict, id } from "./order.model";

export const seatingBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reserve"),
    table: id,
    customer: z.string().trim().min(1).max(100),
    guests: z.int().positive().max(999),
    starts: z.iso.datetime(),
    minutes: z.int().min(15).max(720),
  }),
  z.object({ action: z.literal("cancel"), table: id, booking: id }),
  z.object({ action: z.literal("seat"), table: id, booking: id.optional() }),
  z.object({ action: z.literal("release"), table: id, session: id }),
  z.object({ action: z.literal("move"), table: id, session: id, target: id }),
]);
export async function seating(
  tx: TransactionSql,
  a: Actor,
  b: z.infer<typeof seatingBody>,
) {
  const ids = b.action === "move" ? [b.table, b.target] : [b.table];
  const rows =
    await tx`select t.id,t.status,t.capacity from restaurants_table t join restaurants_floor f on f.id=t.floor_id where f.branch_id=${a.branch} and not t.archived and not f.archived and t.id in ${tx(ids)} order by t.id for update of t`;
  const t = rows.find((r) => r.id === b.table);
  if (!t || rows.length !== ids.length) throw new Conflict("Table unavailable");
  if (b.action === "reserve") {
    const end = new Date(Date.parse(b.starts) + b.minutes * 60000);
    if (
      end.getTime() <= Date.now() ||
      b.guests > t.capacity ||
      (t.status !== "free" && Date.parse(b.starts) <= Date.now())
    )
      throw new Conflict("Check time, seats and table availability");
    if (
      (
        await tx`select id from restaurants_reservation where table_id=${t.id} and not cancelled and starts<${end.toISOString()} and ends>${b.starts}`
      ).length
    )
      throw new Conflict("This time is already booked");
    await tx`insert into restaurants_reservation(table_id,customer,phone,guests,starts,ends,cancelled,created_at,updated_at) values(${t.id},${b.customer},'',${b.guests},${b.starts},${end.toISOString()},false,now(),now())`;
  } else if (b.action === "cancel") {
    if (
      !(
        await tx`update restaurants_reservation set cancelled=true,updated_at=now() where table_id=${t.id} and id=${b.booking} and not cancelled returning id`
      ).length
    )
      throw new Conflict("Booking changed");
  } else if (b.action === "seat") {
    if (t.status !== "free") throw new Conflict("Already occupied");
    await checkBooking(tx, t.id, b.booking);
    const [booking] = b.booking
      ? await tx`update restaurants_reservation set ends=greatest(starts+interval '1 second',now()),updated_at=now() where id=${b.booking} and table_id=${t.id} and not cancelled and starts<=now() and ends>now() returning guests`
      : [];
    if (b.booking && !booking)
      throw new Conflict("Booking is outside its time slot");
    await tx`insert into restaurants_tablesession(table_id,is_active,cover_count,opened_at,created_at,updated_at) values(${t.id},true,${booking?.guests ?? 1},now(),now(),now())`;
    await tx`update restaurants_table set status='occupied' where id=${t.id}`;
  } else {
    const [live] =
      await tx`select id,cover_count from restaurants_tablesession where table_id=${t.id} and id=${b.session} and is_active and checkout_requested_at is null for update`;
    if (!live) throw new Conflict("Session changed or already at checkout");
    if (b.action === "move") {
      const target = rows.find((r) => r.id === b.target);
      if (target?.status !== "free" || target.capacity < live.cover_count)
        throw new Conflict("Choose an available table with enough seats");
      await checkBooking(tx, b.target);
      await tx`update restaurants_tablesession set table_id=${b.target},updated_at=now() where id=${live.id}`;
      await tx`update restaurants_table set status='occupied' where id=${b.target}`;
    } else {
      if (
        (
          await tx`select id from orders_order where session_id=${live.id} and not is_deleted and status<>'cancelled'`
        ).length
      )
        throw new Conflict("Request checkout for this party");
      await tx`update restaurants_tablesession set is_active=false,closed_at=now(),updated_at=now() where id=${live.id}`;
    }
    await tx`update restaurants_table set status='free' where id=${t.id}`;
  }
  return { ok: true };
}
export async function checkBooking(
  tx: TransactionSql,
  table: string,
  booking?: string,
) {
  if (
    (
      await tx`select id from restaurants_reservation where table_id=${table} and not cancelled and starts<=now() and ends>now() and id<>${booking ?? "0"}`
    ).length
  )
    throw new Conflict("Seat the booked party first");
}
