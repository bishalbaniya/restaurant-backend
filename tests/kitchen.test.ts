import { expect, test } from "bun:test";
import { call } from "./request";
import { sql } from "../src/infrastructure/database/database.client";
test("workspace and branch isolation, concurrent readiness and suspension", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Run bash tests/run.sh");
  async function sign(restaurant: string, username = "KitCHen") {
    const r = await call("session", "", {
      restaurant,
      username,
      password: "kitchen1234",
    });
    expect(r.status).toBe(200);
    return (await r.json()).token as string;
  }
  const token = await sign("restaurant-manager");
  const queue = async (t: string) => {
    const r = await call("kitchen", t);
    expect(r.status).toBe(200);
    return (await r.json()) as { id: string; dish: string; status: string }[];
  };
  const tea = (await queue(token)).find((i) => i.dish === "House tea")!;
  expect(tea.status).toBe("preparing");
  const ready = (t: string) =>
    call("kitchen/" + tea.id, t, { status: "ready" });
  for (const t of [
    await sign("lakeside-grill"),
    await sign("himal-bakery"),
    await sign("restaurant-manager", "river_kitchen"),
  ]) {
    expect((await queue(t)).some((i) => i.id === tea.id)).toBe(false);
    expect((await ready(t)).status).toBe(409);
    await call("session", t, undefined, "DELETE");
    expect((await call("kitchen", t)).status).toBe(401);
  }
  expect(
    (await Promise.all([ready(token), ready(token)]))
      .map((r) => r.status)
      .sort(),
  ).toEqual([200, 409]);
  expect((await queue(token)).some((i) => i.id === tea.id)).toBe(false);
  const notices =
    await sql`select role from accounts_notice where key=${"ready:" + tea.id}`;
  expect(notices.map((row) => row.role)).toEqual(["waiter"]);
  const audit =
    await sql`select delta from analytics_auditlog where target_type='orders.OrderItem'
    and target_id=${tea.id} and action='order_item.status' and delta->>'status'='ready'`;
  expect(audit.length).toBe(1);
  await sql`update restaurants_restaurant set status='SUSPENDED' where name='Restaurant Manager'`;
  expect((await call("kitchen", token)).status).toBe(401);
  await sql`update restaurants_restaurant set status='ACTIVE' where name='Restaurant Manager'`;
  expect((await call("kitchen", token)).status).toBe(401);
  await queue(await sign("restaurant-manager"));
}, 60000);
