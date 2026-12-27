import { test, expect } from "bun:test";
import { app } from "../src/app/app";
import { sql } from "../src/infrastructure/database/database.client";
import { call } from "./request";
test("Password login, provisioning, onboarding and lifecycle enforcement", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Run tests/run.sh");
  const password = crypto.randomUUID(),
    origin = "https://admin.example.test";
  Object.assign(process.env, {
    PLATFORM_ORIGIN: origin,
    PLATFORM_USER: "operator",
    PLATFORM_HASH: await Bun.password.hash(password),
  });
  let cookie = "";
  const request = (path: string, body?: object, from = origin) =>
    app.handle(
      new Request("http://localhost/api/v2/platform/" + path, {
        method: body ? "POST" : "GET",
        headers: { origin: from, cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  expect((await request("restaurants")).status).toBe(401);
  const credentials = {
    username: "operator",
    password,
  };
  const signed = await request("session", credentials);
  expect(signed.status).toBe(200);
  expect(signed.headers.get("set-cookie")).toContain("HttpOnly");
  cookie = signed.headers.get("set-cookie")!.split(";")[0];
  expect(
    (await request("session", { ...credentials, password: "incorrect" }))
      .status,
  ).toBe(401);
  expect(
    (await request("session", credentials, "https://elsewhere.example")).status,
  ).toBe(401);
  const activity = await (await request("activity")).json();
  expect(activity.events[0].action).toBe("login");
  expect(activity.usage.sessions).toBeGreaterThanOrEqual(0);
  const tenant = {
    name: "New Bistro",
    slug: "new-bistro",
    username: "admin",
    password: crypto.randomUUID(),
  };
  expect(
    (await request("restaurants", tenant, "https://foreign.test")).status,
  ).toBe(401);
  const create = await request("restaurants", tenant);
  expect(create.status).toBe(200);
  expect(
    (
      await request("restaurants", {
        ...tenant,
        name: "  NEW   bistro ",
        slug: "different-id",
      })
    ).status,
  ).toBe(409);
  const path = "restaurants/" + (await create.json()).id;
  expect((await request("restaurants", tenant)).status).toBe(409);
  const login = async (password: string) =>
    await (
      await call("session", "", {
        username: "ADMIN",
        restaurant: tenant.slug,
        password,
      })
    ).json();
  const temp = await login(tenant.password);
  expect(temp.temporary).toBe(true);
  const business = {
    name: tenant.name,
    legalName: "New Bistro Ltd",
    address: "Kathmandu",
    phone: "123456789",
    pan: "123456789",
    email: "a@example.org",
    branch: "Main",
  };
  expect((await call("setup", temp.token, business)).status).toBe(403);
  const next = crypto.randomUUID();
  expect(
    (
      await call("account/password", temp.token, {
        current: tenant.password,
        password: next,
      })
    ).status,
  ).toBe(200);
  const owner = await login(next);
  const submissions = await Promise.all([
    call("setup", owner.token, business),
    call("setup", owner.token, business),
  ]);
  expect(submissions.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await call("tables", owner.token)).status).toBe(403);
  const change = (status: string) =>
    request(path, { action: "status", status, reason: "Test lifecycle" });
  expect((await change("ACTIVE")).status).toBe(200);
  expect((await call("tables", owner.token)).status).toBe(200);
  expect((await change("SUSPENDED")).status).toBe(200);
  expect((await call("tables", owner.token)).status).toBe(401);
  expect((await change("ACTIVE")).status).toBe(200);
  expect((await call("account", owner.token)).status).toBe(401);
  const detail = await (await request(path)).json();
  expect(detail.branches.length).toBe(1);
  expect(detail.audit.length).toBe(4);
  const reset = crypto.randomUUID();
  expect(
    (
      await request(path, {
        action: "reset",
        reason: "Recovery",
        employee: owner.employee,
        password: reset,
      })
    ).status,
  ).toBe(200);
  expect((await login(reset)).temporary).toBe(true);
  expect(
    (
      await request(path, {
        action: "correct",
        name: "Revised Bistro",
        reason: "Verified signage",
      })
    ).status,
  ).toBe(200);
  const found = await (
    await request("restaurants?q=revised&status=ACTIVE")
  ).json();
  expect(found.rows.map((row: { slug: string }) => row.slug)).toEqual([
    tenant.slug,
  ]);
  expect(
    (await request(path, { action: "revoke", reason: "Lost device" })).status,
  ).toBe(200);
  const revoked = await login(reset);
  expect(
    (await request(path, { action: "revoke", reason: "Revoke all" })).status,
  ).toBe(200);
  expect((await call("account", revoked.token)).status).toBe(401);
  expect((await request("restaurants?status=INVALID")).status).toBe(400);
}, 60000);
