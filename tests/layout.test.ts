import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("floor editing, table locks and branch scoping", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  await sql`delete from login_attempts`;
  const login = async (username: string) =>
    (
      await (
        await call("session", "", {
          username,
          password: "kitchen1234",
          restaurant: "lakeside-grill",
        })
      ).json()
    ).token;
  const token = await login("admin"),
    other = await login("river_admin");
  const post = (body: object, t = token) => call("layout", t, body);
  const get = async (t = token) => (await call("layout", t)).json();
  const { id: floor } = await (
    await post({ action: "floor", name: "Garden", position: 7 })
  ).json();
  const body = {
    action: "table",
    floor,
    number: 44,
    label: "A",
    capacity: 4,
    x: 10,
    y: 10,
    w: 20,
    h: 15,
    shape: "circle",
    status: "free",
    waiter: null,
  };
  expect((await post(body, other)).status).toBe(403);
  expect(
    (await post({ ...body, waiter: (await get(other)).waiters[0].id })).status,
  ).toBe(403);
  expect((await post(body)).status).toBe(200);
  expect((await post(body)).status).toBe(409);
  const data = await get(),
    table = data.tables.find((v: { floor: string }) => v.floor === floor);
  const archive = {
    action: "archiveFloor",
    id: floor,
    revision: data.floors.at(-1).revision,
  };
  expect((await post(archive)).status).toBe(409);
  expect((await post({ ...body, ...table, x: 50 })).status).toBe(200);
  expect((await post({ ...body, ...table, x: 40 })).status).toBe(409);
  const fresh = (await get()).tables.find(
    (v: { floor: string }) => v.floor === floor,
  );
  const waiter = await login("waiter");
  const visible = await (await call("tables", waiter)).json();
  expect(visible.find((t: { id: string }) => t.id === fresh.id)).toMatchObject({
    floorId: floor,
    floorName: "Garden",
    shape: "circle",
    x: 50,
    y: 10,
    w: 20,
    h: 15,
  });
  const remove = {
    action: "archiveTable",
    id: fresh.id,
    revision: fresh.revision,
  };
  await sql`insert into restaurants_reservation(customer,phone,guests,starts,ends,cancelled,table_id,created_at,updated_at) values('Test','123',2,now(),now()+interval '1 hour',false,${fresh.id},now(),now())`;
  expect((await post(remove)).status).toBe(409);
  await sql`update restaurants_reservation set cancelled=true where table_id=${fresh.id}`;
  expect((await post(remove)).status).toBe(200);
  expect((await post(archive)).status).toBe(200);
}, 60000);
