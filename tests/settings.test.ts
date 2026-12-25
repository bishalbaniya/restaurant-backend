import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("settings guard, stale edits and per-device branch isolation", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  const sign = async (username = "admin") =>
    (
      await call("session", "", {
        restaurant: "restaurant-manager",
        username,
        password: "kitchen1234",
      })
    ).json();
  const a = await sign(),
    b = await sign(),
    local = await sign("river_admin");
  const [foreign] =
    await sql`select id from restaurants_branch where restaurant_id<>${a.restaurantId} limit 1`;
  const [other] =
    await sql`select id from restaurants_branch where restaurant_id=${a.restaurantId} and id<>${a.branchId} limit 1`;
  expect((await call("settings", local.token)).status).toBe(403);
  const data = await (await call("settings", a.token)).json();
  const change = {
    ...data,
    pan: "12345",
    phone: "123",
    address: "Lake road",
    email: "staff@example.test",
    tax: "13.00",
    hours: [{ day: 1, open: "08:00", close: "20:00", closed: false }],
  };
  expect(
    (await call("settings", a.token, { ...change, branchId: foreign.id }))
      .status,
  ).toBe(403);
  expect((await call("settings", a.token, change)).status).toBe(200);
  expect((await call("settings", b.token, change)).status).toBe(409);
  expect((await (await call("settings", b.token)).json()).hours).toEqual(
    change.hours,
  );
  expect(
    (await call("account/branch", a.token, { branch: foreign.id })).status,
  ).toBe(403);
  expect(
    (await call("account/branch", local.token, { branch: a.branchId })).status,
  ).toBe(403);
  expect(
    (await call("account/branch", a.token, { branch: other.id })).status,
  ).toBe(200);
  expect((await call("tables", a.token)).status).toBe(401);
  const rotated = await (
    await call("session/refresh", "", { refresh: a.refresh })
  ).json();
  expect(rotated.branchId).toBe(other.id);
  expect((await (await call("account", b.token)).json()).branchId).toBe(
    a.branchId,
  );
  expect((await (await call("settings", rotated.token)).json()).tax).toBe(
    "0.00",
  );
}, 60000);
