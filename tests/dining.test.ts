import { login as startSession } from "../src/modules/auth/auth.service";
import { test, expect } from "bun:test";
import { call } from "./request";
import { sql } from "../src/infrastructure/database/database.client";
test("restaurant management, room visibility and owner boundaries", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  const login = async (
    username: string,
    restaurant = "himal-bakery",
    password = "kitchen1234",
  ) => {
    const session = await startSession({ username, restaurant, password });
    if (!session) throw Error("Expected fixture login for " + username);
    return session;
  };
  const admin = await login("admin"),
    waiter = await login("waiter"),
    other = await login("admin", "lakeside-grill");
  const list = async () => (await call("dining", admin.token)).json();
  const write = async (body: object, expected = 200, token = admin.token) => {
    const result = await call("dining", token, body);
    expect(result.status).toBe(expected);
  };
  expect((await call("dining", waiter.token)).status).toBe(403);
  const branch = admin.branchId;
  await write({ kind: "floor", name: "Upper", parent: branch });
  const floor = (await list()).floor.find(
    (e: { name: string }) => e.name === "Upper",
  ).id;
  await write(
    { kind: "room", name: "Private", parent: floor },
    403,
    other.token,
  );
  await write({ kind: "room", name: "Private", parent: floor });
  const room = (await list()).room[0].id;
  await write({
    kind: "table",
    name: "Window",
    capacity: 6,
    parent: floor,
    room,
  });
  const table = (await list()).table.find(
    (e: { name: string }) => e.name === "Window",
  ).id;
  expect(
    (await (await call("tables", waiter.token)).json()).some(
      (e: { floor: string }) => e.floor === "Upper · Private",
    ),
  ).toBe(true);
  await write({ kind: "remove", target: "room", id: room }, 409);
  for (const [target, id] of Object.entries({ table, room, floor }))
    await write({ kind: "remove", target, id });
  await write({ kind: "menu", name: "Brunch" });
  const menu = (await list()).menu.find(
    (m: { name: string }) => m.name === "Brunch",
  ).id;
  await write({ kind: "category", name: "Bakery", parent: menu });
  const category = (await list()).category.find(
    (c: { parent: string }) => c.parent === menu,
  ).id;
  await write({
    kind: "dish",
    name: "Roll",
    parent: category,
    price: "75",
    station: "kitchen",
    available: true,
  });
  const dish = (await list()).dish.find(
    (d: { parent: string }) => d.parent === category,
  ).id;
  for (const [target, id] of Object.entries({ dish, category, menu }))
    await write({ kind: "remove", target, id });
  const user = await call("team", admin.token, {
    action: "create",
    role: "waiter",
    branch,
    username: "newstaff",
    password: "new-password",
    direct: true,
  });
  expect(user.status).toBe(200);
  expect(
    (await login("newstaff", "himal-bakery", "new-password")).temporary,
  ).toBe(false);
  await write({ kind: "remove", target: "staff", id: (await user.json()).id });
  const createOwner = await call("team", admin.token, {
    action: "create",
    role: "admin",
    branch: null,
    username: "second-owner",
    password: "owner-secret",
    direct: true,
  });
  expect(createOwner.status).toBe(200);
  const second = await login("second-owner", "himal-bakery", "owner-secret");
  const self = {
    action: "self",
    username: "updated-owner",
    current: "owner-secret",
    password: "new-owner-password",
  };
  expect(
    (await call("team", second.token, { ...self, current: "wrong" })).status,
  ).toBe(409);
  expect((await call("team", second.token, self)).status).toBe(200);
  expect((await call("account", second.token)).status).toBe(401);
  expect(
    (await login(self.username, "himal-bakery", self.password)).owner,
  ).toBe(true);
}, 30000);
