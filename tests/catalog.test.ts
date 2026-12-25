import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("restaurant catalog, local prices, variants and historical snapshots", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  await sql`delete from login_attempts`;
  const login = async (username: string, restaurant = "restaurant-manager") =>
    (
      await (
        await call("session", "", {
          username,
          password: "kitchen1234",
          restaurant,
        })
      ).json()
    ).token;
  const token = await login("admin"),
    other = await login("river_admin"),
    foreign = await login("admin", "lakeside-grill");
  const post = (body: object, t = token) => call("catalog", t, body);
  const item = async () =>
    (await (await call("catalog?q=Mocha", token)).json()).items[0];
  const category = { action: "category", name: "Coffee", position: 2 };
  expect((await post(category, other)).status).toBe(403);
  const created = await post(category);
  expect(created.status).toBe(200);
  const dish = {
    action: "dish",
    name: "Mocha",
    category: (await created.json()).id,
    description: "",
    price: "150.00",
    station: "bar",
    available: true,
  };
  expect((await post(dish, foreign)).status).toBe(403);
  expect((await post(dish)).status).toBe(200);
  const { id, revision } = await item();
  const local = {
    action: "local",
    id,
    revision,
    price: "175.00",
    available: true,
    station: "",
  };
  expect((await post(local, foreign)).status).toBe(403);
  expect((await post(local, other)).status).toBe(200);
  expect((await post(local)).status).toBe(409);
  const group = {
    action: "group",
    id,
    revision: (await item()).revision,
    name: "Size",
    required: true,
    max: 1,
    options: [{ name: "Large", price: "20.00" }],
  };
  expect((await post(group)).status).toBe(200);
  const menu = async (t: string) => (await call("menu?search=Mocha", t)).json();
  const [m] = await menu(token);
  expect(m.price).toBe("150.00");
  expect((await menu(other))[0].price).toBe("175.00");
  const order = {
    kind: "takeaway",
    requestId: crypto.randomUUID(),
    items: [{ dish: id, quantity: 1, price: m.price, options: [] as string[] }],
  };
  expect((await call("orders", token, order)).status).toBe(409);
  order.items[0].options = [m.groups[0].options[0].id];
  const sent = await call("orders", token, order);
  expect(sent.status).toBe(200);
  const ticket = (await sent.json()).id;
  expect(
    (await post({ action: "archive", id, revision: (await item()).revision }))
      .status,
  ).toBe(200);
  expect(await menu(token)).toEqual([]);
  const [snapshot] =
    await sql`select unit_price,option_snapshot from orders_orderitem where order_id=${ticket}`;
  expect(snapshot.unit_price).toBe("150.00");
  expect(snapshot.option_snapshot[0].name).toBe("Large");
}, 60000);
