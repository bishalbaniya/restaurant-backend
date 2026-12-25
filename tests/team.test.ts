import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("team permissions, branch isolation, concurrency and device revocation", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Use tests/run.sh");
  const login = async (
    username: string,
    restaurant = "lakeside-grill",
    password = "kitchen1234",
  ) => {
    const res = await call("session", "", { restaurant, username, password });
    expect(res.status).toBe(200);
    return res.json();
  };
  const owner = await login("admin"),
    other = await login("admin", "himal-bakery"),
    local = await login("river_admin");
  const post = (body: object, token = owner.token) => call("team", token, body);
  const get = async (token = owner.token) => (await call("team", token)).json();
  expect((await call("team", local.token)).status).toBe(403);
  const foreign = (await get(other.token)).branches[0].id;
  const site = {
    action: "branch",
    name: "Terrace",
    address: "Lake road",
    phone: "123",
  };
  expect((await post({ ...site, id: foreign })).status).toBe(403);
  const branch = (await (await post(site)).json()).id;
  const revision = (await get()).branches.find(
    (b: { id: string }) => b.id === branch,
  ).revision;
  expect(
    (await post({ ...site, id: branch, revision, name: "Garden" })).status,
  ).toBe(200);
  expect((await post({ ...site, id: branch, revision })).status).toBe(403);
  const password = crypto.randomUUID();
  const create = {
    action: "create",
    role: "waiter",
    username: "Taylor",
    branch,
    password,
  };
  expect((await post({ ...create, branch: foreign })).status).toBe(403);
  expect((await post({ ...create, role: "superadmin" })).status).toBe(400);
  const results = await Promise.all([
    post(create),
    post({ ...create, username: "TAYLOR" }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const id = (await results.find((r) => r.ok)!.json()).id;
  const user = await login("taylor", "lakeside-grill", password);
  expect(user.branchId).toBe(branch);
  expect(user.temporary).toBe(true);
  const revoke = { action: "revoke", id, version: 1 };
  expect((await post(revoke, other.token)).status).toBe(403);
  expect((await post(revoke)).status).toBe(200);
  expect((await call("account", user.token)).status).toBe(401);
  const edit = {
    action: "edit",
    id,
    role: "kitchen",
    username: "Taylor",
    active: false,
    version: 2,
    branch,
  };
  expect((await post({ ...edit, id: owner.employee })).status).toBe(403);
  expect((await post(edit)).status).toBe(200);
  expect((await post(edit)).status).toBe(409);
  expect(
    (
      await call("session", "", {
        restaurant: "lakeside-grill",
        username: "Taylor",
        password,
      })
    ).status,
  ).toBe(401);
  expect((await post({ ...edit, active: true, version: 3 })).status).toBe(200);
  const next = crypto.randomUUID();
  expect(
    (await post({ action: "reset", id, version: 4, password: next })).status,
  ).toBe(200);
  const changed = await login("Taylor", "lakeside-grill", next);
  expect(changed.role).toBe("kitchen");
  expect(changed.temporary).toBe(true);
  const found = await (await call("team?q=tay", owner.token)).json();
  expect(found.staff.map((m: { id: string }) => m.id)).toEqual([id]);
}, 60000);
