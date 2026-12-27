import { test, expect } from "bun:test";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("role checks, rotated sessions, password changes and device revocation", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Run tests/run.sh");
  const restaurant = "himal-bakery";
  const login = (username: string, password = "kitchen1234") =>
    call("session", "", { restaurant, username, password });
  const sign = async (username: string, password?: string) => {
    const response = await login(username, password);
    expect(response.status).toBe(200);
    return (await response.json()) as {
      token: string;
      refresh: string;
      temporary: boolean;
      employee: string;
    };
  };
  const first = await sign("river_waiter");
  expect((await call("kitchen", first.token)).status).toBe(403);
  const refresh = () => call("session/refresh", "", { refresh: first.refresh });
  const results = await Promise.all([refresh(), refresh()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  const rotated = await results.find((r) => r.ok)!.json();
  expect((await call("account", first.token)).status).toBe(401);
  expect((await call("account", rotated.token)).status).toBe(200);
  const other = await sign("river_waiter");
  const devices = await (await call("account/devices", other.token)).json();
  expect(devices.length).toBe(2);
  const id = devices.find((d: { current: boolean }) => !d.current).id;
  const manager = await sign("manager");
  await call("account/devices/" + id, manager.token, undefined, "DELETE");
  expect((await call("account", rotated.token)).status).toBe(200);
  await call("account/devices/" + id, other.token, undefined, "DELETE");
  expect((await call("account", rotated.token)).status).toBe(401);
  await sql`update accounts_employeeprofile set must_change_password=true,auth_version=auth_version+1 where id=${manager.employee}`;
  expect((await call("account", manager.token)).status).toBe(401);
  const temp = await sign("manager");
  expect(temp.temporary).toBe(true);
  expect((await call("kitchen", temp.token)).status).toBe(403);
  const password = crypto.randomUUID();
  expect(
    (
      await call("account/password", temp.token, {
        current: "kitchen1234",
        password,
      })
    ).status,
  ).toBe(200);
  expect(
    (await call("session/refresh", "", { refresh: temp.refresh })).status,
  ).toBe(401);
  expect((await login("manager")).status).toBe(401);
  const next = await sign("manager", password);
  expect(next.temporary).toBe(false);
  expect((await call("kitchen", next.token)).status).toBe(200);
}, 60000);
