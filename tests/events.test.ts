import { test, expect } from "bun:test";
import { app } from "../src/app/app";
import { sql } from "../src/infrastructure/database/database.client";
import { subscribe, changed } from "../src/infrastructure/realtime/events";
import { RedisClient } from "bun";
test("WebSocket rejects unauthenticated clients and filters foreign branch events", async () => {
  if (
    !/^baresto_[0-9]+_[0-9]+_test$/.test(
      (await sql`select current_database() db`)[0].db,
    )
  )
    throw Error("Run tests/run.sh");
  await subscribe();
  const server = app.listen({ hostname: "127.0.0.1", port: 0 }).server!;
  const base = "127.0.0.1:" + server.port + "/api/v2/";
  const connect = () => new WebSocket("ws://" + base + "events");
  try {
    const denied = connect();
    const rejected = new Promise<number>(
      (resolve) => (denied.onclose = (e) => resolve(e.code)),
    );
    denied.onopen = () => denied.send(JSON.stringify({ token: "invalid" }));
    expect(await rejected).toBe(4401);
    const response = await fetch("http://" + base + "session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        restaurant: "lakeside-grill",
        username: "kitchen",
        password: "kitchen1234",
      }),
    });
    const { token, restaurantId, branchId } = await response.json();
    expect(response.status).toBe(200);
    const ws = connect();
    const next = () =>
      new Promise<string>((resolve, reject) => {
        ws.onmessage = (e) => resolve(JSON.parse(String(e.data)).topic);
        ws.onerror = () => reject(Error("Socket failed"));
      });
    const welcome = next();
    ws.onopen = () => ws.send(JSON.stringify({ token }));
    expect(await welcome).toBe("connected");
    const event = next();
    await changed({ restaurant: restaurantId, branch: "-1" }, "foreign");
    if (process.env.REDIS_URL) {
      const publisher = new RedisClient(process.env.REDIS_URL);
      await publisher.publish(
        "baresto:v2:invalidate",
        JSON.stringify({
          restaurant: restaurantId,
          branch: branchId,
          id: crypto.randomUUID(),
          topic: "orders",
        }),
      );
      publisher.close();
    } else
      await changed({ restaurant: restaurantId, branch: branchId }, "orders");
    expect(await event).toBe("orders");
    const closed = new Promise<number>(
      (resolve) => (ws.onclose = (e) => resolve(e.code)),
    );
    await fetch("http://" + base + "session", {
      method: "DELETE",
      headers: { authorization: "Bearer " + token },
    });
    await changed({ restaurant: restaurantId, branch: branchId }, "orders");
    expect(await closed).toBe(4401);
  } finally {
    void server.stop(true);
  }
}, 30000);
