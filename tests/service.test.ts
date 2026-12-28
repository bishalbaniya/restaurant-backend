import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("atomic dine-in submission, stock and serving", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Run tests/run.sh");
  const sign = async (username: string) =>
    (
      await (
        await call("session", "", {
          restaurant: "lakeside-grill",
          username,
          password: "kitchen1234",
        })
      ).json()
    ).token;
  const waiter = await sign("waiter"),
    kitchen = await sign("kitchen");
  const [table] = await (await call("tables", waiter)).json();
  const change = (body: object) =>
    call("tables", waiter, { table: table.id, ...body });
  const booking = {
    action: "reserve",
    customer: "Sam",
    guests: 2,
    starts: new Date(Date.now() - 60000).toISOString(),
    minutes: 90,
  };
  expect((await change(booking)).status).toBe(200);
  expect((await change(booking)).status).toBe(409);
  expect((await change({ action: "seat" })).status).toBe(409);
  const [reserved] = await (await call("tables", waiter)).json();
  expect(reserved.bookings[0].active).toBe(true);
  expect(
    (await change({ action: "seat", booking: reserved.bookings[0].id })).status,
  ).toBe(200);
  const [seated] = await (await call("tables", waiter)).json();
  expect(
    (await change({ action: "release", session: seated.session })).status,
  ).toBe(200);
  const [dish] = await (await call("menu", waiter)).json();
  expect(dish.name).toBe("Grilled trout");
  expect(dish.price).toBe("220.00");
  const [ingredient] =
    await sql`insert into restaurants_ingredient(name,stock,minimum,unit,branch_id) select 'Trout',2,0,'each',f.branch_id from restaurants_floor f join restaurants_table t on t.floor_id=f.id where t.id=${table.id} returning id`;
  await sql`insert into restaurants_recipe(ingredient_id,item_id,quantity) values(${ingredient.id},${dish.id},1)`;
  const body = {
    kind: "dine_in",
    requestId: crypto.randomUUID(),
    table: table.id,
    session: null,
    items: [{ dish: dish.id, quantity: 2, price: dish.price }],
  };
  const send = () => call("orders", waiter, body);
  expect((await call("orders", kitchen, body)).status).toBe(403);
  const pair = await Promise.all([send(), send()]);
  expect(pair.map((r) => r.status)).toEqual([200, 200]);
  const { id } = await pair[0].json();
  expect((await pair[1].json()).id).toBe(id);
  const [notice] = await (await call("notices", kitchen)).json();
  expect(notice.message).toBe(table.label + " · New order");
  expect((await call("notices", await sign("admin"))).status).toBe(403);
  expect(
    (await call("notices/" + notice.id + "/dismiss", waiter, {})).status,
  ).toBe(403);
  expect(
    (await call("notices/" + notice.id + "/dismiss", kitchen, {})).status,
  ).toBe(200);
  expect(await (await call("notices", kitchen)).json()).toEqual([]);
  const [live] = await (await call("tables", waiter)).json();
  expect(live.status).toBe("occupied");
  const [other] =
    await sql`insert into restaurants_table(floor_id,number,label,capacity,shape,plan_h,plan_w,qr_token,qr_code,status,archived) select floor_id,999,'Patio',4,'rectangle',12,16,gen_random_uuid(),'','free',false from restaurants_table where id=${table.id} returning id`;
  expect(
    (await change({ action: "move", target: other.id, session: live.session }))
      .status,
  ).toBe(200);
  expect(
    (await (await call("kitchen", kitchen)).json()).find(
      (r: { ticket: string }) => r.ticket === id,
    ).destination,
  ).toBe("Patio");
  expect(
    (
      await call("tables", waiter, {
        action: "move",
        table: other.id,
        target: table.id,
        session: live.session,
      })
    ).status,
  ).toBe(200);
  expect(
    (await change({ action: "release", session: live.session })).status,
  ).toBe(409);
  expect(
    (
      await call("orders", waiter, {
        ...body,
        requestId: crypto.randomUUID(),
        session: live.session,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await sql`select stock::text from restaurants_ingredient where id=${ingredient.id}`
    )[0].stock,
  ).toBe("0.000");
  expect(
    (
      await sql`select id from restaurants_movement where ingredient_id=${ingredient.id}`
    ).length,
  ).toBe(1);
  const orders = await (await call("orders", waiter)).json();
  const line = orders.find((o: { id: string }) => o.id === id).items[0];
  const serve = () => call("items/" + line.id + "/serve", waiter, {});
  expect((await serve()).status).toBe(409);
  for (const status of ["preparing", "ready"])
    expect((await call("kitchen/" + line.id, kitchen, { status })).status).toBe(
      200,
    );
  expect((await (await call("notices", waiter)).json())[0].event).toBe("ready");
  expect((await serve()).status).toBe(200);
  expect(await (await call("notices", waiter)).json()).toEqual([]);
  expect((await serve()).status).toBe(409);
  expect((await (await call("tables", waiter)).json())[0].billable).toBe(id);
  const cashier = await sign("cashier");
  expect(
    (await call("checkout", waiter, { order: id, discount: "5.00" })).status,
  ).toBe(403);
  const first = (await (await call("checkout", waiter, { order: id })).json())
    .id;
  expect((await call("checkout/undo", waiter, { bill: first })).status).toBe(
    200,
  );
  expect((await (await call("tables", waiter)).json())[0].checkout).toBe(false);
  expect(
    (
      await call("payments", cashier, {
        bill: first,
        method: "cash",
        amount: "440.00",
        expectedBalance: "440.00",
        requestId: crypto.randomUUID(),
      })
    ).status,
  ).toBe(409);
  const issued = await call("checkout", waiter, { order: id });
  expect(issued.status).toBe(200);
  const bill = (await issued.json()).id;
  const [due] = await (await call("bills", cashier)).json();
  expect(due.total).toBe("440.00");
  expect(due.balance).toBe("440.00");
  const part = {
    bill,
    requestId: crypto.randomUUID(),
    method: "cash",
    amount: "100.00",
    expectedBalance: due.balance,
  };
  const collect = () => call("payments", cashier, part);
  expect(
    (await Promise.all([collect(), collect()])).map((r) => r.status),
  ).toEqual([200, 200]);
  expect(
    (await (await call("payments/" + part.requestId, cashier)).json()).amount,
  ).toBe("100.00");
  expect(
    (await call("payments", cashier, { ...part, amount: "99.00" })).status,
  ).toBe(409);
  expect(
    (
      await call("payments", cashier, {
        ...part,
        requestId: crypto.randomUUID(),
      })
    ).status,
  ).toBe(409);
  expect((await call("checkout/undo", waiter, { bill })).status).toBe(409);
  expect((await (await call("tables", waiter)).json())[0].bill).toBeNull();
  const final = {
    bill,
    requestId: crypto.randomUUID(),
    method: "online",
    amount: "340.00",
    expectedBalance: "340.00",
    reference: "QR-100",
  };
  expect((await call("payments", cashier, final)).status).toBe(400);
  const result = await call("payments", cashier, { ...final, confirmed: true });
  expect(result.status).toBe(200);
  expect((await result.json()).paid).toBe(true);
  expect((await (await call("tables", waiter)).json())[0].status).toBe("free");
  expect(
    (await (await call("orders?table=" + table.id, waiter)).json()).some(
      (r: { id: string; status: string }) => r.id === id && r.status === "paid",
    ),
  ).toBe(true);
  await sql`update restaurants_ingredient set stock=4 where id=${ingredient.id}`;
  const pickup = await call("orders", waiter, {
    kind: "takeaway",
    customer: "Rita",
    requestId: crypto.randomUUID(),
    items: [
      { dish: dish.id, quantity: 1, price: dish.price },
      { dish: dish.id, quantity: 1, price: dish.price },
    ],
  });
  expect(pickup.status).toBe(200);
  const pickupId = (await pickup.json()).id;
  const queue = async () =>
    (await (await call("kitchen", kitchen)).json()).filter(
      (line: { ticket: string }) => line.ticket === pickupId,
    );
  const rows = await queue();
  expect(rows[0].destination).toBe("Takeaway · Rita");
  const ids = rows.map((r: { id: string }) => r.id);
  expect(ids).toHaveLength(2);
  expect(
    (
      await call("kitchen", kitchen, {
        ids: [...ids, "99999999"],
        status: "preparing",
      })
    ).status,
  ).toBe(409);
  expect((await queue())[0].status).toBe("pending");
  for (const status of ["preparing", "ready"])
    expect((await call("kitchen", kitchen, { ids, status })).status).toBe(200);
  expect(await queue()).toHaveLength(0);
  const serveAll = (ids: string[]) => call("items/serve", waiter, { ids });
  expect((await serveAll([...ids, "99999999"])).status).toBe(409);
  expect((await serveAll(ids)).status).toBe(200);
  expect((await serveAll(ids)).status).toBe(409);
  const [pickupOrder] =
    await sql`select status from orders_order where id=${pickupId}`;
  expect(pickupOrder.status).toBe("served");
  const [receipt] = await (await call("bills?paid=true", cashier)).json();
  expect(receipt.receipt.payments.length).toBe(2);
  expect(receipt.balance).toBe("0.00");
  expect(
    (
      await sql`select sum(amount)::text paid from payments_paymentrecord where bill_id=${bill}`
    )[0].paid,
  ).toBe("440.00");
}, 60000);
